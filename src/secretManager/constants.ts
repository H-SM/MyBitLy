// GCP Secret Manager secret names, verbatim. This enum is GLOBAL — the same names
// are used in DEV, QA and PROD, so an entry here must exist in every project.
//
// Keep every new name prefixed MYBITLY_ so that
// .github/workflows/provision-secrets.yml (which allow-lists MYBITLY_*) can create and
// rotate it from a GitHub Environment secret of the same name. A name that does not
// match the prefix has to be created by hand in each environment.
//
// Names added here must also match secrets.{dev,qa,prod}.json for anything that is
// mounted as a Cloud Run env var rather than fetched through the Secret Manager API.
export enum Secret {}
