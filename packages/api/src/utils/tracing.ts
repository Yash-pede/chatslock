import { createMiddleware } from "hono/factory"
import { MetricUnit } from "@aws-lambda-powertools/metrics"
import { AWSManager } from "./awsConfig"

/**
 * Per-request observability for the HTTP Lambdas.
 *
 * Logs one structured line and emits low-cardinality metrics in the Powertools
 * namespace: request count, latency, and a success / client-error /
 * server-error counter.
 *
 * Deliberately no `path`/`method` metric dimensions — high cardinality makes
 * the series unqueryable and expensive. Path/method live in the log line.
 *
 * Register right after `withResponse` (so `c.res.status` is the real status)
 * and before `withAuth` (so auth rejections are counted too).
 */
export const withTracing = createMiddleware(async (c, next) => {
  const { logger, metrics } = AWSManager
  const method = c.req.method
  const path = c.req.path
  const started = Date.now()

  try {
    await next()
  } finally {
    const status = c.res.status
    const latencyMs = Date.now() - started

    metrics.addMetric("ApiRequests", MetricUnit.Count, 1)
    metrics.addMetric("ApiLatencyMs", MetricUnit.Milliseconds, latencyMs)
    if (status >= 500) metrics.addMetric("ApiServerErrors", MetricUnit.Count, 1)
    else if (status >= 400) metrics.addMetric("ApiClientErrors", MetricUnit.Count, 1)
    else metrics.addMetric("ApiSuccess", MetricUnit.Count, 1)

    logger.info("request", { method, path, status, latencyMs })

    // Flush here so EMF is emitted even if the handler later throws.
    AWSManager.flushMetrics()
  }
})
