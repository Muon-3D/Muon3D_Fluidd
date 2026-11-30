import base from './vitest.config'
export default { ...base, cacheDir: './.m6-vite', server: { host:'127.0.0.1', port:18436, strictPort:true, fs:{allow:['C:/Users/jack']} } }
