stage              = "production"
node_type          = "cache.t4g.small"
num_cache_clusters = 2
multi_az           = true
# ecs_task_security_group_id is resolved from the running ECS service by
# scripts/infra/redis-apply.sh (override with ECS_TASK_SG=sg-...).
