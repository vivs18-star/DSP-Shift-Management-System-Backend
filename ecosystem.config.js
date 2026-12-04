module.exports = {
  apps: [{
    name: "rivergrand-api",
    script: "dist/main.js",
    instances: "max",
    exec_mode: "cluster",
    autorestart: true,
    max_memory_restart: "1400M",
  }],
};

