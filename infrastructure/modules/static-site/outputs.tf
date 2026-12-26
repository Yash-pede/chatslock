output "bucket_name" {
  description = "S3 bucket the built sites are deployed to (one folder per site)."
  value       = local.bucket_name
}

output "distribution_id" {
  description = "CloudFront distribution id for the main site (used for cache invalidations)."
  value       = aws_cloudfront_distribution.main.id
}

output "cloudfront_domain_name" {
  description = "CloudFront domain for the main site, useful before DNS is live."
  value       = aws_cloudfront_distribution.main.domain_name
}

output "admin_distribution_id" {
  description = "CloudFront distribution id for the admin site (used for cache invalidations)."
  value       = aws_cloudfront_distribution.admin.id
}

output "admin_cloudfront_domain_name" {
  description = "CloudFront domain for the admin site, useful before DNS is live."
  value       = aws_cloudfront_distribution.admin.domain_name
}
