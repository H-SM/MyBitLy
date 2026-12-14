FROM node:24-alpine


RUN apk add --no-cache openssl

WORKDIR /app

USER root

ADD package*.json ./

RUN yarn install

COPY . ./

# RUN npx prisma generate
EXPOSE 3000

CMD ["yarn", "prod"]