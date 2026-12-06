import type { Request, Response } from "express";
import app from "../server/index.js";

export default (request: Request, response: Response) => {
  const url = new URL(request.url, `https://${request.headers.host ?? "localhost"}`);
  const route = url.searchParams.get("__route");

  if (route !== null) {
    url.searchParams.delete("__route");
    const query = url.searchParams.toString();
    request.url = `/api/${route.replace(/^\/+/, "")}${query ? `?${query}` : ""}`;
  }

  return app(request, response);
};
