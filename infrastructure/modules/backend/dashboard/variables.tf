variable "name" {
  description = "Resource name prefix (the dashboard is `<name>-overview`)."
  type        = string
}

variable "aws_region" {
  type = string
}

variable "domain_name" {
  type = string
}

variable "lambda_names" {
  description = "Map of short label → Lambda function name."
  type        = map(string)
}

variable "metrics_namespace" {
  description = "Powertools metrics namespace (defaults to the service name 'chat')."
  type        = string
  default     = "chat"
}

variable "api_gateway_id" {
  description = "HTTP API id (last segment of the execute-api ARN)."
  type        = string
}

variable "appsync_id" {
  description = "AppSync Events API id."
  type        = string
}

variable "dynamodb_table" {
  type    = string
  default = "chat"
}

variable "cache_name" {
  description = "ElastiCache serverless cache name."
  type        = string
  default     = "chat-cache"
}

variable "sqs_queue_name" {
  description = "Name of the FIFO notification queue (AWS/SQS QueueName dimension)."
  type        = string
  default     = ""
}

variable "sqs_dlq_name" {
  description = "Name of the notification dead-letter queue (failed deliveries)."
  type        = string
  default     = ""
}
