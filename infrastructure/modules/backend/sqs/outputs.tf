output "notification_sqs_queue_url" {
  value = module.sqs.queue_url
}

output "notification_sqs_queue_name" {
  description = "Name of the FIFO notification queue (for CloudWatch SQS metrics)."
  value       = module.sqs.queue_name
}

output "notification_sqs_dlq_name" {
  description = "Name of the notification dead-letter queue (failed deliveries)."
  value       = module.sqs.dead_letter_queue_name
}
