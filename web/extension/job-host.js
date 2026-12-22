// The app has DOM access in the offscreen document. Only the trusted extension
// page can request the few APIs Chromium withholds from offscreen documents.
import {draft,drafts} from '../jobs.ts'

const app = browser.runtime.getURL('app/index.html')
let frame
/** Firefox for Android never answers downloads.download for a book made here: the visible page saves it instead. */
export const canSaveHidden = async () => (await browser.runtime.getPlatformInfo().catch(() => null))?.os !== 'android'
export async function hiddenJob(url) {
    if (globalThis.chrome?.offscreen) {
        await chrome.offscreen.createDocument({
            url: url.href, reasons: ['DOM_PARSER', 'BLOBS'],
            justification: 'Read captured articles, process images and build an EPUB after the popup closes.'
        })
    } else if (typeof document !== 'undefined') {
        if (frame) throw Error('Another export is active')
        frame = document.createElement('iframe')
        frame.hidden = true
        frame.src = url.href
        document.body.append(frame)
    } else throw Error('Background document unavailable')
}

async function serve(message, sender) {
    const {task, keys, name, url} = message
    if (task === 'continue') {
        const job = await draft(message.id)
        if (!job || !await canSaveHidden() || job.fields.format !== 'epub' || job.fields.translation || job.fields['ai-summary']) return
        const page = new URL(app)
        page.searchParams.set('hidden','1')
        page.searchParams.set('continued','1')
        page.searchParams.set('resume', job.id)
        return hiddenJob(page)
    }
    if (task === 'read') {
        const allowed = Array.isArray(keys) ? keys : [keys]
        if (!allowed.every(k => ['savedOptions','dalaAnthropic','browserOpenBlocked'].includes(k)
            || k === new URL(sender.url).searchParams.get('capture'))) throw Error('Invalid request')
        return browser.storage.local.get(allowed)
    }
    if (task === 'remove' && keys.startsWith('dalaCapture:')) return browser.storage.local.remove(keys)
    if (task === 'save' && url.startsWith('blob:'+browser.runtime.getURL('')) && name.endsWith('.epub')) {
        const id = await browser.downloads.download({url,filename:name,saveAs:false})
        return {id}
    }
    if (task === 'done') {
        if (message.error) {
            await browser.notifications.create({type:'basic',iconUrl:'icon.png',title:'Dala needs attention',
                message:'Open Reading queue & books to resume or check the page.'}).catch(()=>{})
        }
        if (frame) { frame.remove(); frame = undefined }
        else if (globalThis.chrome?.offscreen) await chrome.offscreen.closeDocument()
    }
}

browser.runtime.onMessage.addListener((message,sender,respond)=>{
    if (message?.action !== 'dala-job' || sender.url?.split('?')[0] !== app ||
        (message.task !== 'continue' && !new URL(sender.url).searchParams.has('hidden'))) return
    serve(message,sender).then(value=>respond({value}),()=>respond({error:'The background export could not finish.'}))
    return true
})

// Paid, interactive, and partially delivered jobs always need a manual resume.
browser.runtime.onStartup?.addListener(async()=>{
    const job=(await drafts()).find(j=>j.automatic && Date.now()-j.created < 86400000)
    if(!job || !await canSaveHidden()) return
    const url=new URL(app)
    url.searchParams.set('hidden','1')
    url.searchParams.set('resume',job.id)
    await hiddenJob(url).catch(()=>{})
})
