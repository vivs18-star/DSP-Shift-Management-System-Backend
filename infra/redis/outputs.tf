output "replication_group_id" {
  value = aws_elasticache_replication_group.this.id
}

# REDIS_HOST: the primary endpoint hostname (not the reader endpoint, not a URL).
output "redis_host" {
  value = aws_elasticache_replication_group.this.primary_endpoint_address
}

output "redis_port" {
  value = aws_elasticache_replication_group.this.port
}

# REDIS_PASSWORD. Read only by scripts/infra/redis-apply.sh, which writes it
# straight into <stage>/rivergrand/secrets.
output "redis_password" {
  value     = random_password.auth_token.result
  sensitive = true
}

output "redis_key_prefix" {
  value = "rg:${var.stage}:"
}

output "redis_security_group_id" {
  value = aws_security_group.redis.id
}
