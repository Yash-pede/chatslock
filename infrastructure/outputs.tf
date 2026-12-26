output "main_site_bucket" {
  description = "S3 bucket the built static sites are deployed to (main/ and admin/ folders)."
  value       = module.main_site.bucket_name
}

output "main_site_distribution_id" {
  description = "CloudFront distribution id for the main-site."
  value       = module.main_site.distribution_id
}

output "main_site_url" {
  description = "Public URL of the main-site."
  value       = "https://${var.domain_name}"
}

output "admin_site_distribution_id" {
  description = "CloudFront distribution id for the admin site."
  value       = module.main_site.admin_distribution_id
}

output "admin_site_url" {
  description = "Public URL of the admin site."
  value       = "https://admin.${var.domain_name}"
}
