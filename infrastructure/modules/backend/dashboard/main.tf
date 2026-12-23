locals {
  api_stage = "$default"
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = "${var.name}-overview"

  dashboard_body = jsonencode({
    widgets = [

      # ---------------------------------------------------------------------
      # 0. Header
      # ---------------------------------------------------------------------
      {
        type   = "text"
        x      = 0
        y      = 0
        width  = 24
        height = 2
        properties = {
          markdown = <<-EOT
            # Chatslock — ${var.name}
            Region `${var.aws_region}` · API `api.${var.domain_name}` · WS `wss.${var.domain_name}`
            _Rows: Custom metrics · Lambda · API Gateway · AppSync · DynamoDB · ElastiCache · SQS · Overview_
          EOT
        }
      },

      # ---------------------------------------------------------------------
      # 1. Custom metrics (top — functional, unchanged)
      # ---------------------------------------------------------------------
      {
        type   = "text"
        x      = 0
        y      = 2
        width  = 24
        height = 1
        properties = {
          markdown = "## Custom metrics (`${var.metrics_namespace}`) — RealtimeRequests / Connections / RealtimeErrors"
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 3
        width  = 12
        height = 6
        properties = {
          title  = "RealtimeRequests by operation"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          # Powertools publishes with the default dimension `service` plus
          # `operation`; the exact dimension set is required to match.
          metrics = [
            [var.metrics_namespace, "RealtimeRequests", "service", "chat", "operation", "message.send", { label = "send" }],
            [var.metrics_namespace, "RealtimeRequests", "service", "chat", "operation", "message.edit", { label = "edit" }],
            [var.metrics_namespace, "RealtimeRequests", "service", "chat", "operation", "message.delete", { label = "delete" }],
            [var.metrics_namespace, "RealtimeRequests", "service", "chat", "operation", "message.typing", { label = "typing" }],
            [var.metrics_namespace, "RealtimeRequests", "service", "chat", "operation", "message.read", { label = "read" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 3
        width  = 12
        height = 6
        properties = {
          title  = "Connections & errors"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          # `Connections` carries `channelNamespace`; `RealtimeErrors` has none
          # beyond the default `service`.
          metrics = [
            [var.metrics_namespace, "Connections", "service", "chat", "channelNamespace", "conversation", { label = "connections (conversation)" }],
            [var.metrics_namespace, "Connections", "service", "chat", "channelNamespace", "user", { label = "connections (user)" }],
            [var.metrics_namespace, "RealtimeErrors", "service", "chat", { label = "errors", color = "#d13212" }],
          ]
        }
      },

      # ---------------------------------------------------------------------
      # 2. Lambda
      # ---------------------------------------------------------------------
      {
        type       = "text"
        x          = 0
        y          = 9
        width      = 24
        height     = 1
        properties = { markdown = "## Lambda" }
      },
      {
        type   = "metric"
        x      = 0
        y      = 10
        width  = 8
        height = 6
        properties = {
          title  = "Invocations"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          metrics = [
            for k, fn in var.lambda_names : ["AWS/Lambda", "Invocations", "FunctionName", fn, { label = k }]
          ]
        }
      },
      {
        type   = "metric"
        x      = 8
        y      = 10
        width  = 8
        height = 6
        properties = {
          title  = "Errors"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          metrics = [
            for k, fn in var.lambda_names : ["AWS/Lambda", "Errors", "FunctionName", fn, { label = k, color = "#d13212" }]
          ]
        }
      },
      {
        type   = "metric"
        x      = 16
        y      = 10
        width  = 8
        height = 6
        properties = {
          title  = "Throttles"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          metrics = [
            for k, fn in var.lambda_names : ["AWS/Lambda", "Throttles", "FunctionName", fn, { label = k, color = "#ff7f0e" }]
          ]
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 16
        width  = 12
        height = 6
        properties = {
          title  = "Duration (p50 / p90 / p99)"
          region = var.aws_region
          view   = "timeSeries"
          metrics = concat([
            for k, fn in var.lambda_names : [
              ["AWS/Lambda", "Duration", "FunctionName", fn, { stat = "p50", label = "${k} p50" }],
              ["AWS/Lambda", "Duration", "FunctionName", fn, { stat = "p90", label = "${k} p90" }],
              ["AWS/Lambda", "Duration", "FunctionName", fn, { stat = "p99", label = "${k} p99" }],
            ]
          ]...)
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 16
        width  = 12
        height = 6
        properties = {
          title  = "Concurrent executions (max)"
          region = var.aws_region
          view   = "timeSeries"
          metrics = [
            for k, fn in var.lambda_names : ["AWS/Lambda", "ConcurrentExecutions", "FunctionName", fn, { stat = "Maximum", label = k }]
          ]
        }
      },

      # ---------------------------------------------------------------------
      # 3. API Gateway (HTTP API)
      # ---------------------------------------------------------------------
      {
        type       = "text"
        x          = 0
        y          = 22
        width      = 24
        height     = 1
        properties = { markdown = "## API Gateway (HTTP API)" }
      },
      {
        type   = "metric"
        x      = 0
        y      = 23
        width  = 8
        height = 6
        properties = {
          title  = "Request count"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          metrics = [
            ["AWS/ApiGateway", "Count", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { label = "requests" }]
          ]
        }
      },
      {
        type   = "metric"
        x      = 8
        y      = 23
        width  = 8
        height = 6
        properties = {
          title   = "4xx / 5xx"
          region  = var.aws_region
          view    = "timeSeries"
          stacked = false
          stat    = "Sum"
          metrics = [
            ["AWS/ApiGateway", "4xx", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { label = "4xx", color = "#e6b800" }],
            ["AWS/ApiGateway", "5xx", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { label = "5xx", color = "#d13212" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 16
        y      = 23
        width  = 8
        height = 6
        properties = {
          title  = "Latency (p50 / p90 / p99)"
          region = var.aws_region
          view   = "timeSeries"
          metrics = [
            ["AWS/ApiGateway", "Latency", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { stat = "p50", label = "p50" }],
            ["AWS/ApiGateway", "Latency", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { stat = "p90", label = "p90" }],
            ["AWS/ApiGateway", "Latency", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { stat = "p99", label = "p99" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 29
        width  = 12
        height = 5
        properties = {
          title  = "Integration latency (p90)"
          region = var.aws_region
          view   = "timeSeries"
          metrics = [
            ["AWS/ApiGateway", "IntegrationLatency", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { stat = "p90", label = "integration p90" }]
          ]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 29
        width  = 12
        height = 5
        properties = {
          title  = "Data processed"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          metrics = [
            ["AWS/ApiGateway", "DataProcessed", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { label = "bytes" }]
          ]
        }
      },

      # ---------------------------------------------------------------------
      # 4. AppSync Events
      # ---------------------------------------------------------------------
      {
        type       = "text"
        x          = 0
        y          = 34
        width      = 24
        height     = 1
        properties = { markdown = "## AppSync Events (WebSocket)" }
      },
      {
        type   = "metric"
        x      = 0
        y      = 35
        width  = 8
        height = 6
        properties = {
          title  = "Connections"
          region = var.aws_region
          view   = "timeSeries"
          metrics = [
            ["AWS/AppSync", "ConnectSuccess", "ApiId", var.appsync_id, { label = "connect success" }],
            ["AWS/AppSync", "ConnectClientError", "ApiId", var.appsync_id, { label = "connect client error", color = "#e6b800" }],
            ["AWS/AppSync", "ConnectServerError", "ApiId", var.appsync_id, { label = "connect server error", color = "#d13212" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 8
        y      = 35
        width  = 8
        height = 6
        properties = {
          title   = "Subscriptions"
          region  = var.aws_region
          view    = "timeSeries"
          stacked = false
          metrics = [
            ["AWS/AppSync", "SubscribeSuccess", "ApiId", var.appsync_id, { label = "subscribe success" }],
            ["AWS/AppSync", "SubscribeClientError", "ApiId", var.appsync_id, { label = "subscribe client error", color = "#e6b800" }],
            ["AWS/AppSync", "SubscribeServerError", "ApiId", var.appsync_id, { label = "subscribe server error", color = "#d13212" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 16
        y      = 35
        width  = 8
        height = 6
        properties = {
          title   = "Publish"
          region  = var.aws_region
          view    = "timeSeries"
          stacked = false
          metrics = [
            ["AWS/AppSync", "PublishSuccess", "ApiId", var.appsync_id, { label = "publish success" }],
            ["AWS/AppSync", "PublishClientError", "ApiId", var.appsync_id, { label = "publish client error", color = "#e6b800" }],
            ["AWS/AppSync", "PublishServerError", "ApiId", var.appsync_id, { label = "publish server error", color = "#d13212" }],
          ]
        }
      },

      # ---------------------------------------------------------------------
      # 5. DynamoDB
      # ---------------------------------------------------------------------
      {
        type       = "text"
        x          = 0
        y          = 41
        width      = 24
        height     = 1
        properties = { markdown = "## DynamoDB — table `${var.dynamodb_table}`" }
      },
      {
        type   = "metric"
        x      = 0
        y      = 42
        width  = 8
        height = 6
        properties = {
          title  = "Consumed capacity (sum)"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          metrics = [
            ["AWS/DynamoDB", "ConsumedReadCapacityUnits", "TableName", var.dynamodb_table, { label = "read" }],
            ["AWS/DynamoDB", "ConsumedWriteCapacityUnits", "TableName", var.dynamodb_table, { label = "write" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 8
        y      = 42
        width  = 8
        height = 6
        properties = {
          title  = "Throttled requests"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          metrics = [
            ["AWS/DynamoDB", "ThrottledRequests", "TableName", var.dynamodb_table, { label = "throttles", color = "#d13212" }],
            ["AWS/DynamoDB", "SystemErrors", "TableName", var.dynamodb_table, { label = "system errors", color = "#e6b800" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 16
        y      = 42
        width  = 8
        height = 6
        properties = {
          title  = "Successful request latency (avg)"
          region = var.aws_region
          view   = "timeSeries"
          metrics = [
            ["AWS/DynamoDB", "SuccessfulRequestLatency", "TableName", var.dynamodb_table, "Operation", "Query", { label = "Query" }],
            ["AWS/DynamoDB", "SuccessfulRequestLatency", "TableName", var.dynamodb_table, "Operation", "GetItem", { label = "GetItem" }],
            ["AWS/DynamoDB", "SuccessfulRequestLatency", "TableName", var.dynamodb_table, "Operation", "PutItem", { label = "PutItem" }],
            ["AWS/DynamoDB", "SuccessfulRequestLatency", "TableName", var.dynamodb_table, "Operation", "UpdateItem", { label = "UpdateItem" }],
          ]
        }
      },

      # ---------------------------------------------------------------------
      # 6. ElastiCache (serverless)
      # ---------------------------------------------------------------------
      {
        type       = "text"
        x          = 0
        y          = 48
        width      = 24
        height     = 1
        properties = { markdown = "## ElastiCache (Valkey serverless)" }
      },
      {
        type   = "metric"
        x      = 0
        y      = 49
        width  = 12
        height = 6
        properties = {
          title  = "Cache hits vs misses"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          metrics = [
            ["AWS/ElastiCache", "CacheHits", "ServerlessCacheName", var.cache_name, { label = "hits" }],
            ["AWS/ElastiCache", "CacheMisses", "ServerlessCacheName", var.cache_name, { label = "misses", color = "#e6b800" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 49
        width  = 12
        height = 6
        properties = {
          title  = "Connections & evictions"
          region = var.aws_region
          view   = "timeSeries"
          metrics = [
            ["AWS/ElastiCache", "CurrConnections", "ServerlessCacheName", var.cache_name, { stat = "Average", label = "connections" }],
            ["AWS/ElastiCache", "Evictions", "ServerlessCacheName", var.cache_name, { stat = "Sum", label = "evictions", color = "#d13212" }],
          ]
        }
      },

      # ---------------------------------------------------------------------
      # 7. Overview — different visualisations
      # ---------------------------------------------------------------------
      {
        type       = "text"
        x          = 0
        y          = 55
        width      = 24
        height     = 1
        properties = { markdown = "## Overview" }
      },
      {
        type   = "metric"
        x      = 0
        y      = 56
        width  = 6
        height = 6
        properties = {
          title  = "Requests by operation (share)"
          region = var.aws_region
          view   = "pie"
          stat   = "Sum"
          metrics = [
            [var.metrics_namespace, "RealtimeRequests", "service", "chat", "operation", "message.send", { label = "send" }],
            [var.metrics_namespace, "RealtimeRequests", "service", "chat", "operation", "message.edit", { label = "edit" }],
            [var.metrics_namespace, "RealtimeRequests", "service", "chat", "operation", "message.delete", { label = "delete" }],
            [var.metrics_namespace, "RealtimeRequests", "service", "chat", "operation", "message.read", { label = "read" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 6
        y      = 56
        width  = 6
        height = 6
        properties = {
          title  = "Lambda invocations (total)"
          region = var.aws_region
          view   = "singleValue"
          stat   = "Sum"
          metrics = [
            for k, fn in var.lambda_names : ["AWS/Lambda", "Invocations", "FunctionName", fn, { label = k }]
          ]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 56
        width  = 6
        height = 6
        properties = {
          title  = "API 5xx (last hour, sum)"
          region = var.aws_region
          view   = "singleValue"
          stat   = "Sum"
          metrics = [
            ["AWS/ApiGateway", "5xx", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { label = "5xx" }]
          ]
        }
      },
      {
        type   = "metric"
        x      = 18
        y      = 56
        width  = 6
        height = 6
        properties = {
          title  = "Lambda errors (last hour, sum)"
          region = var.aws_region
          view   = "singleValue"
          stat   = "Sum"
          metrics = [
            for k, fn in var.lambda_names : ["AWS/Lambda", "Errors", "FunctionName", fn, { label = k }]
          ]
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 62
        width  = 12
        height = 6
        properties = {
          title   = "API requests (stacked)"
          region  = var.aws_region
          view    = "timeSeries"
          stacked = true
          stat    = "Sum"
          metrics = [
            ["AWS/ApiGateway", "Count", "ApiId", var.api_gateway_id, "Stage", local.api_stage, { label = "requests" }]
          ]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 62
        width  = 12
        height = 6
        properties = {
          title   = "DynamoDB capacity (stacked)"
          region  = var.aws_region
          view    = "timeSeries"
          stacked = true
          stat    = "Sum"
          metrics = [
            ["AWS/DynamoDB", "ConsumedReadCapacityUnits", "TableName", var.dynamodb_table, { label = "read" }],
            ["AWS/DynamoDB", "ConsumedWriteCapacityUnits", "TableName", var.dynamodb_table, { label = "write" }],
          ]
        }
      },

      # ---------------------------------------------------------------------
      # 8. App-level request telemetry (Powertools `withTracing` middleware)
      # ---------------------------------------------------------------------
      {
        type   = "text"
        x      = 0
        y      = 68
        width  = 24
        height = 1
        properties = {
          markdown = "## App request telemetry — ApiRequests / ApiLatencyMs / RealtimeLatencyMs"
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 69
        width  = 12
        height = 6
        properties = {
          title  = "API requests vs errors"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          # Low-cardinality counters from `withTracing` (no path/method dims).
          metrics = [
            [var.metrics_namespace, "ApiRequests", { label = "requests" }],
            [var.metrics_namespace, "ApiClientErrors", { label = "4xx", color = "#e6b800" }],
            [var.metrics_namespace, "ApiServerErrors", { label = "5xx", color = "#d13212" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 69
        width  = 6
        height = 6
        properties = {
          title  = "API latency p90 (ms)"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "p90"
          metrics = [
            [var.metrics_namespace, "ApiLatencyMs", { label = "api p90" }]
        ] }
      },
      {
        type   = "metric"
        x      = 18
        y      = 69
        width  = 6
        height = 6
        properties = {
          title  = "Realtime latency p90 (ms)"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "p90"
          metrics = [
            [var.metrics_namespace, "RealtimeLatencyMs", { label = "realtime p90" }]
          ]
        }
      },

      # ---------------------------------------------------------------------
      # 9. AppSync Events — live connections (gauges)
      # ---------------------------------------------------------------------
      {
        type       = "text"
        x          = 0
        y          = 75
        width      = 24
        height     = 1
        properties = { markdown = "## AppSync Events — live connections" }
      },
      {
        type   = "metric"
        x      = 0
        y      = 76
        width  = 12
        height = 6
        properties = {
          title  = "Active connections (current sockets)"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Average"
          metrics = [
            ["AWS/AppSync", "ActiveConnections", "ApiId", var.appsync_id, { label = "active connections" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 76
        width  = 12
        height = 6
        properties = {
          title  = "Active subscriptions (current)"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Average"
          metrics = [
            ["AWS/AppSync", "ActiveSubscriptions", "ApiId", var.appsync_id, { label = "active subscriptions" }],
          ]
        }
      },

      # ---------------------------------------------------------------------
      # 10. SQS notifications
      # ---------------------------------------------------------------------
      {
        type       = "text"
        x          = 0
        y          = 82
        width      = 24
        height     = 1
        properties = { markdown = "## SQS notifications — push delivery (`${var.sqs_queue_name}` / DLQ `${var.sqs_dlq_name}`)" }
      },
      {
        type   = "metric"
        x      = 0
        y      = 83
        width  = 8
        height = 6
        properties = {
          title   = "Enqueued / received / deleted"
          region  = var.aws_region
          view    = "timeSeries"
          stacked = false
          stat    = "Sum"
          metrics = [
            ["AWS/SQS", "NumberOfMessagesSent", "QueueName", var.sqs_queue_name, { label = "sent (enqueued)" }],
            ["AWS/SQS", "NumberOfMessagesReceived", "QueueName", var.sqs_queue_name, { label = "received" }],
            ["AWS/SQS", "NumberOfMessagesDeleted", "QueueName", var.sqs_queue_name, { label = "deleted (done)" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 8
        y      = 83
        width  = 8
        height = 6
        properties = {
          title  = "Backlog & oldest age"
          region = var.aws_region
          view   = "timeSeries"
          metrics = [
            ["AWS/SQS", "ApproximateNumberOfMessagesVisible", "QueueName", var.sqs_queue_name, { stat = "Average", label = "visible (backlog)" }],
            ["AWS/SQS", "ApproximateAgeOfOldestMessage", "QueueName", var.sqs_queue_name, { stat = "Maximum", label = "oldest age (s)", color = "#e6b800" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 16
        y      = 83
        width  = 8
        height = 6
        properties = {
          title  = "Dead-letter (failed)"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Average"
          metrics = [
            ["AWS/SQS", "ApproximateNumberOfMessagesVisible", "QueueName", var.sqs_dlq_name, { label = "dlq visible (failed)", color = "#d13212" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 89
        width  = 12
        height = 6
        properties = {
          title  = "Worker — dispatched / skipped / errors"
          region = var.aws_region
          view   = "timeSeries"
          stat   = "Sum"
          metrics = [
            [var.metrics_namespace, "NotificationsSent", "service", "chat", { label = "sent" }],
            [var.metrics_namespace, "NotificationsSkipped", "service", "chat", { label = "skipped", color = "#e6b800" }],
            [var.metrics_namespace, "NotificationErrors", "service", "chat", { label = "errors", color = "#d13212" }],
          ]
        }
      },
      {
        type   = "metric"
        x      = 12
        y      = 89
        width  = 12
        height = 6
        properties = {
          title  = "Worker Lambda — invocations & errors"
          region = var.aws_region
          view   = "timeSeries"
          metrics = [
            ["AWS/Lambda", "Invocations", "FunctionName", "notification_sqs", { stat = "Sum", label = "invocations" }],
            ["AWS/Lambda", "Errors", "FunctionName", "notification_sqs", { stat = "Sum", label = "errors", color = "#d13212" }],
          ]
        }
      },
    ]
  })
}
