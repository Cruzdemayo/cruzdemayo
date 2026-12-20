p='server/src/app.ts'
s=open(p,encoding='utf-8').read()

# add security headers middleware after express.json
old_json = "app.use(express.json({ limit: '1mb' }));"
new_json = "app.use(express.json({ limit: '1mb' }));\n  // Security headers middleware\n  app.use((_req, _res, next) => {\n    _res.setHeader('X-Content-Type-Options', 'nosniff');\n    _res.setHeader('X-Frame-Options', 'SAMEORIGIN');\n    _res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');\n    _res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');\n    if (env.NODE_ENV === 'production') {\n      _res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');\n    }\n    next();\n  });"
assert old_json in s
s=s.replace(old_json,new_json,1)

# adjust CORS: same-origin by default unless env.corsOrigin set to explicit origins list
old_cors = "app.use(\n    cors({\n      origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',').map((s) => s.trim()),\n    }),\n  );"
new_cors = "app.use(\n    cors({\n      origin: env.corsOrigin === '*' ? 'http://localhost:3000' : env.corsOrigin?.split(',').map((s) => s.trim()) || 'http://localhost:3000',\n      credentials: true,\n    }),\n  );"
assert old_cors in s
s=s.replace(old_cors,new_cors,1)

# trust proxy for rate limiting behind possible reverse proxy
old_trust = "app.disable('x-powered-by');"
new_trust = "app.enable('trust proxy');\n  app.disable('x-powered-by');"
assert old_trust in s
s=s.replace(old_trust,new_trust,1)

open(p,'w',encoding='utf-8',newline='').write(s)
print('app.ts patched')
PYEOF