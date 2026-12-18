import { randomUUID } from "node:crypto";
import type { Request } from "express";
import { pinoHttp } from "pino-http";
import type { Logger } from "pino";
import { requestError } from "../logger.js";

type CorrelatedRequest = Request & { requestId?: string };
export function requestLogging(logger: Logger) {
  return pinoHttp({
    logger, quietReqLogger: true, customAttributeKeys: { reqId: "requestId" }, wrapSerializers: false,
    genReqId: (req, res) => {
      const incoming = req.headers["x-request-id"];
      const id = typeof incoming === "string" && /^[A-Za-z\d_-]{1,128}$/.test(incoming) ? incoming : randomUUID();
      (req as CorrelatedRequest).requestId = id;
      res.setHeader("x-request-id", id);
      return id;
    },
    serializers: {
      req: (req: CorrelatedRequest) => ({ id: req.requestId, method: req.method }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      err: requestError,
    },
    // Route matching happens after this middleware creates the request logger.
    // Add the template at completion, when Express has selected the handler.
    customSuccessObject: (req, _res, object) => ({ ...object, route: (req as Request).route?.path ?? "[unmatched]" }),
    customErrorObject: (req, _res, _error, object) => ({ ...object, route: (req as Request).route?.path ?? "[unmatched]" }),
  });
}
