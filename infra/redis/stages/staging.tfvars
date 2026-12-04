stage              = "staging"
node_type          = "cache.t4g.micro"
num_cache_clusters = 2
multi_az           = false
# ecs_task_security_group_id is resolved from the running ECS service by
# scripts/infra/redis-apply.sh (override with ECS_TASK_SG=sg-...).
