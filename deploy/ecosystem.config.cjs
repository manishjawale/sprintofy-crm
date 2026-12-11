// PM2 config for running the API without Docker:  pm2 start deploy/ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [{
    name: 'sprintofy-crm-api',
    cwd: __dirname + '/../server',
    script: 'src/index.js',
    node_args: '--env-file=.env',
    instances: 1,
    max_memory_restart: '400M',
    env: { NODE_ENV: 'production' },
  }],
};
