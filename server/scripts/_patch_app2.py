p='server/src/app.ts'
s=open(p,encoding='utf-8').read()

# mount reports router after salesRouter
old_mount = "api.use(salesRouter);\n  api.use(dispatchRouter);"
new_mount = "api.use(salesRouter);\n  api.use(reportsRouter);\n  api.use(dispatchRouter);"
assert old_mount in s
s=s.replace(old_mount,new_mount,1)

open(p,'w',encoding='utf-8',newline='').write(s)
print('app.ts mounted reports')
PYEOF