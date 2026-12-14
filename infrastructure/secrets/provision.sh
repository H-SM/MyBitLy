#!/usr/bin/env bash
# Idempotently create/update Secret Manager secrets and bind the org team tag.
# Ported from comms-service; team tag is configurable for mybitly,
# matching the WIF CI SA (YOUR_TEAM-ci-cd) whose loop_secret_editor is
# conditioned on resource.matchTag("YOUR_ORG_ID/team", "YOUR_TEAM").
#
# Reads the FULL GitHub Actions secrets context as a JSON object on stdin
# (i.e. `toJSON(secrets)`): {"MYBITLY_DATABASE_URL": "...", "GITHUB_TOKEN": "...", ...}
#
# ALLOW-LIST BY PREFIX: only keys starting with MYBITLY_ are provisioned to GCP.
# Everything else (GITHUB_TOKEN, CI-only tokens, the WIF fallback key, etc.) is
# ignored — this is how a secret stays pipeline-only and never reaches Cloud Run.
# The GitHub secret name is the GCP secret name verbatim:
#   GitHub MYBITLY_DATABASE_URL  ->  GCP "MYBITLY_DATABASE_URL"
# Whatever lands in Secret Manager is exactly what src/secretManager/constants.ts and
# secrets.*.json reference. (Never name a CI-only secret MYBITLY_* — it would get
# provisioned; see DENY_REGEX.)
#
# Usage: provision.sh <project-id> <team> [location] [target-secret]
#
# target-secret (optional): when set, only that one MYBITLY_* secret is processed
# (it must exist in the MYBITLY_* set on stdin, else the run fails). Empty/omitted
# means process every MYBITLY_* secret — the default sync-all behaviour.
#
# Per provisioned secret:
#   - create if missing (automatic replication, or user-managed if <location> given)
#   - bind YOUR_ORG_ID/team/<team> (idempotent; Secret Manager is tag-supported)
#   - add a new version ONLY when the value differs from the current latest-enabled
#     value, then disable the previous enabled version (never destroy)
#
# Requires the caller to hold loop_secret_creator (unconditional) +
# loop_secret_editor (team-tag conditioned) + loop_tag_binder (unconditional).
# versions.destroy is intentionally never used.
set -euo pipefail

PROJECT_ID="$1"
TEAM="$2"
LOCATION="${3:-}"
TARGET="${4:-}"
PREFIX="MYBITLY_"

# DENY-LIST: CI-only secrets that happen to share the MYBITLY_ prefix and must NEVER
# reach Secret Manager or Cloud Run. MYBITLY_CI_CD_CREDENTIALS_JSON_DEV holds a service
# account private key — provisioning it would copy that key into Secret Manager where
# the runtime SA could read it. Matched as an ERE against the whole name.
# (Prefer renaming new CI-only secrets so they don't start with MYBITLY_ at all; this
# list exists because MYBITLY_CI_CD_CREDENTIALS_JSON_DEV predates the prefix convention.)
DENY_REGEX='^MYBITLY_CI_CD_'

PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
TAG_VALUE="YOUR_ORG_ID/team/${TEAM}"

INPUT=$(cat)

# Only keys with the allow-list prefix. The key is used verbatim as the GCP name.
NAMES=$(echo "$INPUT" | jq -r --arg p "$PREFIX" '
  to_entries[] | select(.key | startswith($p)) | .key')

# Drop deny-listed CI-only names, and say so loudly — a silently skipped secret
# looks identical to a missing one.
if [ -n "$NAMES" ]; then
  DENIED=$(echo "$NAMES" | grep -E "$DENY_REGEX" || true)
  if [ -n "$DENIED" ]; then
    echo "Excluding CI-only secret(s) matching $DENY_REGEX — never provisioned to GCP:"
    echo "$DENIED" | sed 's/^/  - /'
    NAMES=$(echo "$NAMES" | grep -Ev "$DENY_REGEX" || true)
  fi
fi

if [ -z "$NAMES" ]; then
  echo "No provisionable ${PREFIX}* secrets found in the GitHub secrets context — nothing to provision."
  exit 0
fi

# Optional single-secret targeting: narrow NAMES to the one requested secret.
# A typo'd/absent name fails loudly rather than silently no-op'ing.
if [ -n "$TARGET" ]; then
  if echo "$NAMES" | grep -qx "$TARGET"; then
    NAMES="$TARGET"
    echo "Targeting a single secret: $TARGET"
  else
    echo "Target secret '$TARGET' is not a ${PREFIX}* secret in this environment's GitHub secrets." >&2
    echo "Available ${PREFIX}* secrets:" >&2
    echo "$NAMES" | sed 's/^/  - /' >&2
    exit 1
  fi
fi

# NAME MAP: GitHub secret name -> GCP secret name.
#
# Currently a pass-through: every MyBitLy secret uses the GitHub name verbatim, which is
# the convention to keep. An entry is only ever needed for a GCP secret that ALREADY
# exists in a non-conforming form and cannot be renamed — e.g. a lowercase name, which
# GitHub can never produce because it normalises secret names to uppercase, or a name
# shared with another service. Such a secret otherwise falls outside the MYBITLY_
# allow-list and can only be created and tagged by hand, which needs loop_tag_binder
# that engineers don't hold.
#
# A new secret named MYBITLY_* hits the default branch and needs no entry.
# Any GCP name added here MUST match src/secretManager/constants.ts and secrets.*.json.
gcp_name_for() {
  case "$1" in
    # MYBITLY_LEGACY_EXAMPLE) echo "legacy_lowercase_name" ;;
    *) echo "$1" ;;
  esac
}

provisioned=0
while IFS= read -r NAME; do
  [ -z "$NAME" ] && continue
  VALUE=$(echo "$INPUT" | jq -r --arg k "$NAME" '.[$k] // ""')
  GCP_NAME=$(gcp_name_for "$NAME")

  if [ "$GCP_NAME" != "$NAME" ]; then
    echo "----- $NAME -> $GCP_NAME (legacy name) -----"
  else
    echo "----- $NAME -----"
  fi

  # 1. Create the secret shell if it doesn't exist.
  # loop_secret_creator is unconditional — a create cannot be tag-conditioned
  # since the resource has no tags yet.
  if gcloud secrets describe "$GCP_NAME" --project="$PROJECT_ID" >/dev/null 2>&1; then
    echo "secret $GCP_NAME already exists — skipping create."
  else
    if [ -n "$LOCATION" ]; then
      echo "creating secret $GCP_NAME (location=$LOCATION, user-managed replication)"
      gcloud secrets create "$GCP_NAME" --project="$PROJECT_ID" \
        --replication-policy=user-managed --locations="$LOCATION"
    else
      echo "creating secret $GCP_NAME (automatic replication)"
      gcloud secrets create "$GCP_NAME" --project="$PROJECT_ID" --replication-policy=automatic
    fi
  fi

  # 2. Bind the org team tag BEFORE touching versions (idempotent list-then-create).
  # Order matters: the SA's secretmanager.versions.access is conditional on the
  # team tag, so the value-compare read in step 3 would be denied on a secret
  # that isn't tagged yet — which made the compare fall through to "changed" and add
  # a duplicate version on every pre-tag run. Tagging first fixes that.
  RESOURCE="//secretmanager.googleapis.com/projects/${PROJECT_NUMBER}/secrets/${GCP_NAME}"
  EXISTING=$(gcloud resource-manager tags bindings list \
    --parent="$RESOURCE" --format="value(tagValueNamespacedName)" 2>/dev/null || true)
  if echo "$EXISTING" | grep -qx "$TAG_VALUE"; then
    echo "tag $TAG_VALUE already bound to $GCP_NAME — skipping."
  else
    echo "binding $TAG_VALUE to secret $GCP_NAME"
    gcloud resource-manager tags bindings create \
      --tag-value="$TAG_VALUE" --parent="$RESOURCE" --quiet
  fi

  # 3. Add a new version only when the value changed; disable the previous one.
  if [ -n "$VALUE" ]; then
    HAS_CURRENT="false"
    CURRENT=""
    if CURRENT=$(gcloud secrets versions access latest --secret="$GCP_NAME" --project="$PROJECT_ID" 2>/dev/null); then
      HAS_CURRENT="true"
    fi

    if [ "$HAS_CURRENT" = "true" ] && [ "$CURRENT" = "$VALUE" ]; then
      echo "secret $GCP_NAME value unchanged — skipping version add."
    else
      PREV_VERSION=""
      if [ "$HAS_CURRENT" = "true" ]; then
        PREV_VERSION=$(gcloud secrets versions list "$GCP_NAME" --project="$PROJECT_ID" \
          --filter="state=ENABLED" --sort-by="~createTime" --limit=1 \
          --format="value(name)" 2>/dev/null || true)
      fi

      echo "secret $GCP_NAME value changed — adding new version"
      printf '%s' "$VALUE" | gcloud secrets versions add "$GCP_NAME" \
        --project="$PROJECT_ID" --data-file=-

      if [ -n "$PREV_VERSION" ]; then
        echo "disabling previous version $PREV_VERSION of secret $GCP_NAME"
        gcloud secrets versions disable "$PREV_VERSION" \
          --secret="$GCP_NAME" --project="$PROJECT_ID" --quiet
      fi
    fi
  else
    echo "no value provided for $GCP_NAME — created shell only, no version seeded."
  fi

  provisioned=$((provisioned + 1))
done <<< "$NAMES"

echo "Done — provisioned/checked $provisioned secret(s)."
