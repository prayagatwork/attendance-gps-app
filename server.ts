import "dotenv/config";
import express from "express";
import { bootstrapApi } from "./apps/api/src/bootstrap.js";

let api: ReturnType<typeof bootstrapApi> | null = null;
const app = express();
app.disable("x-powered-by");

function getApi() {
  api ??= bootstrapApi().catch((error) => {
    api = null;
    throw error;
  });
  return api;
}

app.get("/", (_request, response) => {
  response.redirect(302, "/login");
});

app.use((request, response, next) => {
  void getApi()
    .then(({ app: apiApp }) => apiApp(request, response, next))
    .catch(next);
});

export default app;
