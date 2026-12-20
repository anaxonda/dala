import { build } from 'esbuild'
import { mkdir, copyFile, writeFile } from 'node:fs/promises'
import { READER_SCRIPT } from './vendor/reader-assets.ts'

const dir = 'build/site'
await mkdir(dir,{recursive:true})
await build({entryPoints:['app.ts','capture.ts'], bundle:true, outdir:dir, target:'es2022', minify:true})
for (const file of ['index.html','style.css']) await copyFile(file,dir+'/'+file)
await writeFile(dir+'/reader.js', READER_SCRIPT)
