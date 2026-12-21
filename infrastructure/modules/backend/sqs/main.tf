module "sqs" {
  source = "terraform-aws-modules/sqs/aws"

  name       = "notification"
  create_dlq = true
  redrive_policy = {
    # default is 5 for this module
    maxReceiveCount = 3
  }
  fifo_queue = true
}

resource "aws_lambda_event_source_mapping" "sqs_lambda" {
  event_source_arn = module.sqs.queue_arn
  function_name    = var.notification_sqs_lambda_arn
  batch_size       = 1

  scaling_config {
    maximum_concurrency = 50
  }
}
