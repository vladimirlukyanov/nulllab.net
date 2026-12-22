module "website-static-cloudfront-s3" {
  source  = "nulllogic/website-static-cloudfront-s3/aws"
  version = "~> 1.0"

  zone_name = "nulllab.net"

  sites = {
    # Keep the key "main": the module's `moved` blocks map the 0.x resources to it,
    # so the upgrade updates the existing bucket and distribution in place.
    main = {
      domain       = "nulllab.net"
      www_redirect = true # 0.x always served www.nulllab.net and redirected it

      # Google Search Console domain verification (live record, keep it)
      txt_records = [var.google_site_verification] # full "google-site-verification=…" value from .env

      s3 = {
        bucket     = "nulllab.net"
        index_html = false
      }

      cloudfront = {
        default_root_object = "index.html"
        price_class         = "PriceClass_200"

        # 0.x ignored these values and used 3600/86400; 1.0 applies them.
        # `make sync` invalidates /* on every deploy, so a long edge TTL is safe.
        cache = {
          min_ttl     = 31536000
          max_ttl     = 31536000
          default_ttl = 31536000
        }

        # Fingerprinted Astro build files never change under the same name
        assets_cache = {
          min_ttl     = 31536000
          max_ttl     = 31536000
          default_ttl = 31536000
        }
      }

      headers = {
        content_security_policy = "frame-src youtube.com www.youtube.com www.youtube-nocookie.com; frame-ancestors 'none'; default-src 'none'; img-src * data:; media-src 'self'; script-src 'self' 'unsafe-inline' www.youtube.com www.youtube-nocookie.com; style-src 'self' 'unsafe-inline'; object-src 'none' ; manifest-src 'self'"
      }
    }

    # Shared CDN for static files (images, fonts, video) used by nulllab.net.
    # Files are served as-is: no index rewrite, no 404 page, cached for a year,
    # so upload new versions under new names instead of overwriting.
    cdn = {
      domain = "cdn.nulllab.net"

      s3 = {
        bucket = "cdn.nulllab.net"
      }

      # CORS for every site in this module: https://nulllab.net and https://www.nulllab.net
      cors = {
        allow_module_sites = true
      }

      cloudfront = {
        price_class            = "PriceClass_200"
        index_rewrite          = false
        cache                  = { min_ttl = 0, default_ttl = 31536000, max_ttl = 31536000 }
        assets_cache           = { path_patterns = [] }
        custom_error_responses = []
      }

      headers = {
        content_security_policy = "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox"
        custom = {
          "Cross-Origin-Resource-Policy" = "cross-origin"
        }
      }
    }
  }

  providers = {
    aws.main         = aws.main
    aws.acm_provider = aws.acm_provider
  }

  tags = {
    Project     = "nulllab.net"
    Environment = "dev"
    Terraform   = "true"
  }
}
