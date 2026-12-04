output "cloudfront_id" {
  value = module.website-static-cloudfront-s3.cloudfront_ids["main"]
}

output "cdn_cloudfront_id" {
  value = module.website-static-cloudfront-s3.cloudfront_ids["cdn"]
}

output "cdn_bucket_name" {
  value = module.website-static-cloudfront-s3.bucket_names["cdn"]
}
