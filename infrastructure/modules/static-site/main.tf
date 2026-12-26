terraform {
  required_providers {
    aws = {
      source                = "hashicorp/aws"
      configuration_aliases = [aws.us_east_1]
    }
  }
}

# The zone is managed outside this config (same lookup the API gateway does).
data "aws_route53_zone" "main" {
  name = var.domain_name
}

locals {
  apex_domain  = var.domain_name
  www_domain   = "www.${var.domain_name}"
  admin_domain = "admin.${var.domain_name}"

  # One bucket hosts every static site, one folder per site. Each CloudFront
  # origin points at its folder with `origin_path`, so deployments are plain
  # `s3 sync ... s3://<bucket>/<folder>` uploads.
  bucket_name  = "${var.resource_name}-main-site"
  main_folder  = "main"
  admin_folder = "admin"

  main_records = {
    apex      = { name = local.apex_domain, type = "A" }
    apex_ipv6 = { name = local.apex_domain, type = "AAAA" }
    www       = { name = local.www_domain, type = "A" }
    www_ipv6  = { name = local.www_domain, type = "AAAA" }
  }

  admin_records = {
    admin      = { name = local.admin_domain, type = "A" }
    admin_ipv6 = { name = local.admin_domain, type = "AAAA" }
  }
}

# Renames from when the module only served the main site. Without these the
# existing distribution and DNS records would be destroyed and recreated.
moved {
  from = aws_cloudfront_distribution.site
  to   = aws_cloudfront_distribution.main
}

moved {
  from = aws_route53_record.site["apex"]
  to   = aws_route53_record.main["apex"]
}

moved {
  from = aws_route53_record.site["apex_ipv6"]
  to   = aws_route53_record.main["apex_ipv6"]
}

moved {
  from = aws_route53_record.site["www"]
  to   = aws_route53_record.main["www"]
}

moved {
  from = aws_route53_record.site["www_ipv6"]
  to   = aws_route53_record.main["www_ipv6"]
}

# CloudFront only accepts certificates from us-east-1. One certificate covers
# every domain the sites serve so both distributions share one validation flow.
resource "aws_acm_certificate" "site" {
  provider                  = aws.us_east_1
  domain_name               = local.apex_domain
  subject_alternative_names = [local.www_domain, local.admin_domain]
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "cert_validation" {
  for_each = {
    for dvo in aws_acm_certificate.site.domain_validation_options : dvo.domain_name => {
      name   = dvo.resource_record_name
      record = dvo.resource_record_value
      type   = dvo.resource_record_type
    }
  }

  allow_overwrite = true
  zone_id         = data.aws_route53_zone.main.zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.record]
  ttl             = 60
}

resource "aws_acm_certificate_validation" "site" {
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.site.arn
  validation_record_fqdns = [for record in aws_route53_record.cert_validation : record.fqdn]
}

# Private bucket; only CloudFront reads from it.
resource "aws_s3_bucket" "site" {
  bucket = local.bucket_name
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket = aws_s3_bucket.site.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_cloudfront_origin_access_control" "site" {
  name                              = local.bucket_name
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# Each distribution may only read its own folder.
resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.site.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowCloudFrontReadMain"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = "${aws_s3_bucket.site.arn}/${local.main_folder}/*"
        Condition = {
          StringEquals = {
            "AWS:SourceArn" = aws_cloudfront_distribution.main.arn
          }
        }
      },
      {
        Sid       = "AllowCloudFrontReadAdmin"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = "${aws_s3_bucket.site.arn}/${local.admin_folder}/*"
        Condition = {
          StringEquals = {
            "AWS:SourceArn" = aws_cloudfront_distribution.admin.arn
          }
        }
      },
    ]
  })
}

data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

data "aws_cloudfront_cache_policy" "caching_disabled" {
  name = "Managed-CachingDisabled"
}

# chatslock.com + www
resource "aws_cloudfront_distribution" "main" {
  enabled             = true
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  aliases             = [local.apex_domain, local.www_domain]

  origin {
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_id                = "s3-main"
    origin_path              = "/${local.main_folder}"
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  # HTML and the .well-known association files must never be stale.
  default_cache_behavior {
    target_origin_id       = "s3-main"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = data.aws_cloudfront_cache_policy.caching_disabled.id
  }

  # Vite fingerprints filenames under assets/, so cache them forever.
  ordered_cache_behavior {
    path_pattern           = "assets/*"
    target_origin_id       = "s3-main"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = data.aws_cloudfront_cache_policy.caching_optimized.id
  }

  custom_error_response {
    error_code         = 403
    response_code      = 200
    response_page_path = "/index.html"
  }

  custom_error_response {
    error_code         = 404
    response_code      = 200
    response_page_path = "/index.html"
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.site.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}

# admin.chatslock.com
resource "aws_cloudfront_distribution" "admin" {
  enabled             = true
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  aliases             = [local.admin_domain]

  origin {
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_id                = "s3-admin"
    origin_path              = "/${local.admin_folder}"
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  # HTML entry points must never be stale.
  default_cache_behavior {
    target_origin_id       = "s3-admin"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = data.aws_cloudfront_cache_policy.caching_disabled.id
  }

  # Expo fingerprints every static asset under _expo/, so cache them forever.
  ordered_cache_behavior {
    path_pattern           = "_expo/*"
    target_origin_id       = "s3-admin"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = data.aws_cloudfront_cache_policy.caching_optimized.id
  }

  custom_error_response {
    error_code         = 403
    response_code      = 200
    response_page_path = "/index.html"
  }

  custom_error_response {
    error_code         = 404
    response_code      = 200
    response_page_path = "/index.html"
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.site.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}

# Point the domains at their distributions. allow_overwrite upserts the apex
# and www records in case they pre-exist outside Terraform.
resource "aws_route53_record" "main" {
  for_each = local.main_records

  zone_id         = data.aws_route53_zone.main.zone_id
  name            = each.value.name
  type            = each.value.type
  allow_overwrite = true

  alias {
    name                   = aws_cloudfront_distribution.main.domain_name
    zone_id                = aws_cloudfront_distribution.main.hosted_zone_id
    evaluate_target_health = false
  }
}

resource "aws_route53_record" "admin" {
  for_each = local.admin_records

  zone_id         = data.aws_route53_zone.main.zone_id
  name            = each.value.name
  type            = each.value.type
  allow_overwrite = true

  alias {
    name                   = aws_cloudfront_distribution.admin.domain_name
    zone_id                = aws_cloudfront_distribution.admin.hosted_zone_id
    evaluate_target_health = false
  }
}
