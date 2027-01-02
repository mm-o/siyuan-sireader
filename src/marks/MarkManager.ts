/**
 * 统一标注管理器 - PDF/EPUB 双格式
 */
import type{Plugin}from'siyuan'
import{Overlayer}from'foliate-js/overlayer.js'
import { getDatabase, type Annotation, type AnnotationType } from '@/core/database'
import { cloneStorageValue } from '@/core/storage'
import { trackPending } from '@/core/storage'
import { t } from '@/i18n'
const compactNumber = (value: number, digits = 1) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

type Format='pdf'|'epub'
type HighlightColor='yellow'|'red'|'green'|'blue'|'purple'|'orange'|'pink'
type MarkStyle='highlight'|'underline'|'outline'|'dotted'|'dashed'|'double'|'squiggly'|'mask'
type MarkType='bookmark'|'highlight'|'note'|'vocab'

interface Mark{id:string;type:MarkType;format:Format;cfi?:string;section?:number;page?:number;rects?:Array<{page?:number;x:number;y:number;w:number;h:number}>;text?:string;color?:HighlightColor;style?:MarkStyle;flashcard?:any;note?:string;tags?:string[];title?:string;image?:string;timestamp:number;progress?:number;textOffset?:number;blockId?:string;blockIds?:string[];chapter?:string;customOrder?:number}

export const COLORS=[{name:'黄色',color:'yellow'as const,bg:'#ffeb3b'},{name:'红色',color:'red'as const,bg:'#ef5350'},{name:'绿色',color:'green'as const,bg:'#66bb6a'},{name:'蓝色',color:'blue'as const,bg:'#42a5f5'},{name:'紫色',color:'purple'as const,bg:'#ab47bc'},{name:'橙色',color:'orange'as const,bg:'#ff9800'},{name:'粉色',color:'pink'as const,bg:'#ec407a'}]
export const STYLES=[{type:'highlight'as const,name:'高亮',text:'A'},{type:'underline'as const,name:'下划线',text:'A'},{type:'outline'as const,name:'边框',text:'A'},{type:'squiggly'as const,name:'波浪线',text:'A'}]
export const getColorMap=()=>Object.fromEntries(COLORS.map(c=>[c.color,c.bg]))
export const toTimestamp=(v:unknown,fallback=0):number=>{
  if(typeof v==='number')return Number.isFinite(v)?v:fallback
  if(v instanceof Date){const t=v.getTime();return Number.isFinite(t)?t:fallback}
  if(typeof v==='string'&&v){const n=Number(v);if(Number.isFinite(n))return n;const t=Date.parse(v);if(Number.isFinite(t))return t}
  return fallback
}
export const formatTime=(ts:number)=>{const d=new Date(toTimestamp(ts));return`${d.getFullYear()}-${(d.getMonth()+1).toString().padStart(2,'0')}-${d.getDate().toString().padStart(2,'0')}`}

const db=async()=>getDatabase()

export const listAnnotations=async(book:string,type?:AnnotationType)=>{
  const items=await(await db()).getAnnotations(book)
  return type?items.filter(item=>item.type===type):items
}
export const removeAnnotation=async(id:string,book?:string)=>await(await db()).deleteAnnotation(id,book)
export const syncAnnotations=async(book:string,types:AnnotationType[],annotations:Annotation[])=>{
  const database=await db()
  await database.saveAnnotations(book,types,annotations)
}
export const replaceAnnotationsByType=async(book:string,type:AnnotationType,annotations:Annotation[])=>syncAnnotations(book,[type],annotations)

const getNoteColor=(color?:string)=>color==='purple'?'#ab47bc':'#2196f3'
const getColorBg=(color?:HighlightColor)=>COLORS.find(c=>c.color===color)?.bg||'#ffeb3b'
const clozeRectsFromRange=(range?:Range,cloze?:string[]):DOMRect[]=>{
  if(!range||!cloze?.length)return[]
  const doc=range.startContainer.ownerDocument
  if(!doc)return[]
  const segs:Array<{node:Text;start:number;end:number;offset:number}>=[]
  let full=''
  const pushNode=(node:Text)=>{
    const startOff=node===range.startContainer?range.startOffset:0
    const endOff=node===range.endContainer?range.endOffset:node.length
    if(endOff<=startOff)return
    const chunk=node.data.slice(startOff,endOff)
    segs.push({node,start:full.length,end:full.length+chunk.length,offset:startOff})
    full+=chunk
  }
  if(range.startContainer.nodeType===3&&range.startContainer===range.endContainer){
    pushNode(range.startContainer as Text)
  }else{
    const walker=doc.createTreeWalker(range.commonAncestorContainer,NodeFilter.SHOW_TEXT)
    let cur:Node|null
    while((cur=walker.nextNode())){
      if(range.intersectsNode(cur))pushNode(cur as Text)
    }
  }
  const out:DOMRect[]=[]
  let cursor=0
  for(const word of cloze){
    if(!word)continue
    let idx=full.indexOf(word,cursor)
    if(idx<0)idx=full.indexOf(word)
    if(idx<0)continue
    const endIdx=idx+word.length
    cursor=endIdx
    const s=segs.find(g=>idx>=g.start&&idx<g.end)
    const e=segs.find(g=>endIdx>g.start&&endIdx<=g.end)
    if(!s||!e)continue
    try{
      const sub=doc.createRange()
      sub.setStart(s.node,s.offset+(idx-s.start))
      sub.setEnd(e.node,e.offset+(endIdx-e.start))
      for(const r of Array.from(sub.getClientRects()))if(r.width>0&&r.height>0)out.push(r)
    }catch{}
  }
  return out
}
const drawMask=(rects:DOMRect[],{revealed=false,range,cloze,label,kind}:{color?:string;revealed?:boolean;range?:Range;cloze?:string[];label?:string;kind?:string}={})=>{
  const g=document.createElementNS('http://www.w3.org/2000/svg','g')
  try{
    const doc=range?.startContainer?.ownerDocument
    const bodyEl=doc?.body
    const bodyStyle=bodyEl&&doc?.defaultView?.getComputedStyle?doc.defaultView.getComputedStyle(bodyEl):null
    const pageBg=bodyStyle?.backgroundColor&&bodyStyle.backgroundColor!=='rgba(0, 0, 0, 0)'&&bodyStyle.backgroundColor!=='transparent'
      ? bodyStyle.backgroundColor
      : (getComputedStyle(document.documentElement).getPropertyValue('--b3-theme-background').trim()||'#ffffff')
    const isDark=document.documentElement.getAttribute('data-theme-mode')==='dark'
    const palette:Record<string,string>={
      cloze:isDark?'#818cf8':'#4f46e5',
      qa:isDark?'#a78bfa':'#7c3aed',
      heading:isDark?'#2dd4bf':'#0d9488',
      excerpt:isDark?'#fbbf24':'#d97706',
    }
    const accent=palette[kind||'']||getComputedStyle(document.documentElement).getPropertyValue('--b3-theme-primary').trim()||'#3575f0'
    const fontFamily=bodyStyle?.fontFamily||'inherit'
    const bodyFontSize=parseFloat(bodyStyle?.fontSize||'')
    const safeRects=rects.filter(r=>r.width>0&&r.height>0&&r.height<200)
    if(!safeRects.length)return g

    const appendRects=(list:DOMRect[],fill:string,opacity:string,rx:string,stroke?:string,dash='3 2')=>{
      const layer=document.createElementNS('http://www.w3.org/2000/svg','g')
      layer.setAttribute('fill',fill);layer.setAttribute('fill-opacity',opacity)
      if(stroke){layer.setAttribute('stroke',stroke);layer.setAttribute('stroke-width','1');if(dash)layer.setAttribute('stroke-dasharray',dash);layer.setAttribute('stroke-opacity','0.6')}
      for(const {left,top,width,height} of list){
        const el=document.createElementNS('http://www.w3.org/2000/svg','rect')
        el.setAttribute('x',String(left));el.setAttribute('y',String(top));el.setAttribute('width',String(width));el.setAttribute('height',String(height));el.setAttribute('rx',rx)
        layer.append(el)
      }
      g.append(layer)
    }
    const appendUnderline=(list:DOMRect[],color:string,opacity:string,dash?:string)=>{
      for(const {left,top,width,height} of list){
        const ln=document.createElementNS('http://www.w3.org/2000/svg','line')
        ln.setAttribute('x1',String(left));ln.setAttribute('y1',String(top+height-1))
        ln.setAttribute('x2',String(left+width));ln.setAttribute('y2',String(top+height-1))
        ln.setAttribute('stroke',color);ln.setAttribute('stroke-width','1.4');ln.setAttribute('stroke-opacity',opacity)
        if(dash)ln.setAttribute('stroke-dasharray',dash)
        g.append(ln)
      }
    }
    const appendLeftBar=(r:DOMRect,color:string,width:number,opacity:string,dash?:string)=>{
      if(dash){
        const ln=document.createElementNS('http://www.w3.org/2000/svg','line')
        ln.setAttribute('x1',String(r.left+1.5));ln.setAttribute('y1',String(r.top+2))
        ln.setAttribute('x2',String(r.left+1.5));ln.setAttribute('y2',String(r.top+Math.max(8,r.height-2)))
        ln.setAttribute('stroke',color);ln.setAttribute('stroke-width',String(width));ln.setAttribute('stroke-dasharray',dash);ln.setAttribute('stroke-opacity',opacity)
        g.append(ln)
        return
      }
      const bar=document.createElementNS('http://www.w3.org/2000/svg','rect')
      bar.setAttribute('x',String(r.left));bar.setAttribute('y',String(r.top+2))
      bar.setAttribute('width',String(width));bar.setAttribute('height',String(Math.max(8,r.height-4)))
      bar.setAttribute('rx','1.2');bar.setAttribute('fill',color);bar.setAttribute('fill-opacity',opacity)
      g.append(bar)
    }

    // 1. 摘录卡：琥珀暖金轻底 + 左侧引号竖线 + 底部细点线，优雅突出而不遮挡原文
    if(kind==='excerpt'){
      appendRects(safeRects,accent,'0.11','2')
      appendLeftBar(safeRects[0],accent,2.5,'0.85')
      appendUnderline(safeRects,accent,'0.55','2 2')
      return g
    }

    // 2. 挖空卡：整句淡靛蓝底 + 局部关键词清晰虚线遮罩框
    const targetRects=cloze?.length?clozeRectsFromRange(range,cloze).filter(r=>r.width>0&&r.height>0&&r.height<200):[]
    if(targetRects.length){
      appendRects(safeRects,accent,'0.11','2')
      if(!revealed){
        appendRects(targetRects,pageBg,'1','4')
        appendRects(targetRects,accent,'0.24','4',accent,'3 2')
      }else{
        appendRects(targetRects,accent,'0.30','3')
      }
      return g
    }

    // 3. 问答（紫罗兰 + 虚线竖条 + Q ·）与 标题（青碧 + 实心粗竖条 + 底线 + # 粗体）差异化渲染
    const isHeading=kind==='heading'
    if(revealed){
      appendRects(safeRects,accent,isHeading?'0.11':'0.13','2')
      appendLeftBar(safeRects[0],accent,isHeading?3:2.5,'0.75',isHeading?undefined:'3 2')
      if(isHeading)appendUnderline(safeRects,accent,'0.5')
      return g
    }
    appendRects(safeRects,pageBg,'1','2')
    appendRects(safeRects,accent,isHeading?'0.06':'0.07','2')
    const first=safeRects[0]
    appendLeftBar(first,accent,isHeading?3:2.5,'0.82',isHeading?undefined:'3 2')
    if(isHeading)appendUnderline([first],accent,'0.45')
    if(label){
      const fontSize=Number.isFinite(bodyFontSize)&&bodyFontSize>0?Math.round(bodyFontSize):Math.max(12,Math.round(first.height*0.82))
      const prefix=isHeading?'# ':'Q · '
      const maxChars=Math.max(4,Math.floor((first.width-24)/fontSize))
      const text=label.length>maxChars?`${label.slice(0,maxChars-1)}…`:label
      const t=document.createElementNS('http://www.w3.org/2000/svg','text')
      t.setAttribute('x',String(first.left+9))
      t.setAttribute('y',String(first.top+first.height*0.78))
      t.setAttribute('fill',accent)
      t.setAttribute('font-size',String(fontSize))
      t.setAttribute('font-family',fontFamily)
      t.setAttribute('font-weight',isHeading?'600':'500')
      t.textContent=`${prefix}${text}`
      g.append(t)
    }
  }catch{}
  return g
}
const formatTooltipHtml=(text:string)=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>')
const compactMarkRects=(rects?:Array<{page?:number;x:number;y:number;w:number;h:number}>)=>rects?.map(r=>({ ...r,x:compactNumber(r.x),y:compactNumber(r.y),w:compactNumber(r.w),h:compactNumber(r.h) }))
const normalizeTags=(tags?:unknown[])=>Array.from(new Set((tags||[]).map(tag=>String(tag||'').trim()).filter(Boolean)))
export const parseMarkTags=(value='')=>normalizeTags(value.split(/[#;\uFF1B,\uFF0C\u3001\n]/))
export const formatMarkTags=(tags?:unknown[])=>normalizeTags(tags).join(', ')
export const getMarkTags=(item:any)=>normalizeTags(item?.tags||[])
export const collectMarkTags=(source:any[]|any=[],extra:unknown[]=[])=>{const items=Array.isArray(source)?source:source?.getAll?.()||[];return [...new Set([...items.flatMap(getMarkTags),...normalizeTags(extra)])].sort((a,b)=>a.localeCompare(b)).slice(0,24)}
export const toggleMarkTags=(tags:unknown[]=[],next:unknown[]=[])=>{const base=normalizeTags(tags),items=normalizeTags(next);return normalizeTags(items.every(tag=>base.includes(tag))?base.filter(tag=>!items.includes(tag)):[...base,...items])}
export type MarkTagGroup={name:string;tags:string[]}
const isUngroupedTagGroup=(name='')=>/^(?:未分组|ungrouped)$/i.test(name.trim())
export const parseMarkTagPresets=(value=''):MarkTagGroup[]=>value.split('\n').map(line=>{const [name,tags='']=line.split(/[:\uFF1A]/);return{name:name?.trim(),tags:parseMarkTags(tags)}}).filter(group=>group.name&&(group.tags.length||isUngroupedTagGroup(group.name)))
export const collectMarkTagGroups=(source:any[]|any=[],extra:unknown[]=[],preset=(globalThis as any).window?.__sireader_settings?.annotationTagPresets||'')=>{const ungroupedLabel=t('ungrouped','未分组'),presetGroups=parseMarkTagPresets(preset),groups=presetGroups.filter(group=>!isUngroupedTagGroup(group.name)),ungroupedPreset=presetGroups.find(group=>isUngroupedTagGroup(group.name)),used=collectMarkTags(source,extra),presetTags=new Set(groups.flatMap(group=>group.tags)),ungrouped=normalizeTags([...(ungroupedPreset?.tags||[]),...used.filter(tag=>!presetTags.has(tag))]);return[...groups,{name:ungroupedLabel,tags:ungrouped}]}
export const createTooltip=(config:{icon:string;iconColor:string;title:string;content:string;id?:string})=>{
  const{icon,iconColor,title,content,id}=config
  const header=`<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-bottom:1px solid color-mix(in srgb,var(--b3-border-color) 65%,transparent)"><span style="display:inline-flex;align-items:center;gap:4px;height:18px;padding:0 6px;border-radius:4px;background:color-mix(in srgb,${iconColor} 14%,transparent);color:${iconColor};font-size:11px;font-weight:600;line-height:1"><svg style="width:11px;height:11px;flex-shrink:0"><use xlink:href="${icon}"/></svg><span>${title}</span></span>${id?`<span style="font-size:11px;color:var(--b3-theme-on-surface-variant);opacity:.72">${id}</span>`:''}</div>`
  return header+content
}

const tooltipHideTimers = new WeakMap<HTMLElement, number>()

export const showTooltip=(tooltip:HTMLElement,x:number,y:number)=>{
  clearTimeout(tooltipHideTimers.get(tooltip));tooltipHideTimers.delete(tooltip)
  Object.assign(tooltip.style,{opacity:'0',transform:'translateY(-8px)',display:'block',left:x+'px',top:y+'px'})
  requestAnimationFrame(()=>{
    const{width:w,height:h}=tooltip.getBoundingClientRect()
    Object.assign(tooltip.style,{left:Math.max(10,Math.min(window.innerWidth-w-10,x))+'px',top:Math.max(10,Math.min(window.innerHeight-h-10,y))+'px',opacity:'1',transform:'translateY(0)'})
  })
}

export const hideTooltip=(tooltip:HTMLElement,delay=200)=>{
  clearTimeout(tooltipHideTimers.get(tooltip))
  tooltip.style.opacity='0'
  tooltip.style.transform='translateY(-8px)'
  tooltipHideTimers.set(tooltip,window.setTimeout(()=>{tooltipHideTimers.delete(tooltip);tooltip.style.display='none'},delay))
}

export const formatAuthor=(a:any):string=>Array.isArray(a)?a.map(c=>typeof c==='string'?c:c?.name).filter(Boolean).join(', '):typeof a==='string'?a:a?.name||''
export const getChapterName=(params:{cfi?:string;page?:number;isPdf?:boolean;toc?:any[];location?:any}):string=>{
  const{cfi,page,isPdf,toc,location}=params
  if(cfi&&(location?.tocItem?.label||location?.tocItem?.title))return location.tocItem.label||location.tocItem.title
  if(isPdf&&page&&toc)for(let i=toc.length-1;i>=0;i--){const item=toc[i],pageNum=item.pageNumber||item.page;if(pageNum&&pageNum<=page)return item.fullPath||item.label||item.title}
  return''
}



export interface MarkManagerConfig{format:Format;view?:any;plugin:Plugin;bookUrl:string;reader?:any}

export class MarkManager{
  private format:Format
  private view:any
  private bookUrl:string
  private marks:Mark[]=[]
  private revealedMasks=new Set<string>()
  private noteTooltip:HTMLDivElement|null=null
  private noteTooltipTimer=0
  private noteTooltipMarkId=''
  private docRanges=new WeakMap<Document,Map<string,{range:Range;mark:Mark}>>()
  private marksMap=new Map<string,Mark>()
  private markIndex:Map<number,Mark[]>|null=null
  private undoStack:Mark[]=[]
  private persistenceQueue:Promise<void>=Promise.resolve()
  private autoSyncQueue:Promise<void>=Promise.resolve()
  private dirty=false
  private reader:any
  private initialized=false

  constructor(cfg:MarkManagerConfig){
    this.format=cfg.format
    this.view=cfg.view
    this.bookUrl=cfg.bookUrl
    this.reader=cfg.reader
    if(this.view)this.setupListeners()
  }

  async init(){
    await this.load()
    this.initialized=true
    if(this.format!=='pdf')await this.loadCalibre()
    // reader.open() 早于 MarkManager 创建，已加载的章节已错过 create-overlay，这里补画一次。
    this.renderLoadedSections()
  }

  private notifyMarks=()=>window.dispatchEvent(new CustomEvent('sireader:marks-updated',{detail:{bookUrl:this.bookUrl}}))
  private drawMark=(m:Mark)=>m.cfi?this.view?.addAnnotation?.({value:m.cfi,color:m.color,note:m.note}).catch((e:any)=>console.warn('[Mark] draw failed',e)):Promise.resolve()
  private renderLoadedSections(){
    for(const {index} of this.view?.renderer?.getContents?.()||[]){
      for(const m of this.marksBySection(index))void this.drawMark(m)
    }
  }

  /** 从数据库加载标注 */
  private async load(){
    try{
      const annotations=await listAnnotations(this.bookUrl)
      this.marks=[]
      this.marksMap.clear()
      this.markIndex=null
      this.dirty=false
      annotations.forEach(a=>{
        const data=a.data||{}
        this.add({
          id:a.id,
          type:a.type as MarkType,
          format:data.format||this.format,
          cfi:data.cfi||a.loc,
          section:data.section,
          page:data.page,
          rects:compactMarkRects(data.rects),
          text:a.text,
          color:a.color as HighlightColor,
          style:data.style,
          flashcard:data.flashcard||undefined,
          note:a.note,
          tags:normalizeTags(a.tags),
          timestamp:toTimestamp(a.created),
          blockId:a.block,
          blockIds:data.blockIds,
          chapter:a.chapter,
          title:data.title,
          image:data.image,
          progress:data.progress,
          textOffset:data.textOffset,
          customOrder:data.customOrder
        })
      })
    }catch(e){console.error('[Mark]',e)}
  }

  private toAnnotation=(m:Mark):Annotation=>({
        id:m.id,
        book:this.bookUrl,
        type:m.type,
        loc:m.cfi||`${m.page||m.section||0}`,
        text:m.text||'',
        note:m.note||'',
        tags:normalizeTags(m.tags),
        color:m.color||'yellow',
        data:{
          format:m.format,
          cfi:m.cfi,
          section:m.section,
          page:m.page,
          rects:compactMarkRects(m.rects),
          style:m.style,
          ...(m.flashcard?{flashcard:m.flashcard}:{}),
          title:m.title,
          image:m.image,
          progress:m.progress,
          textOffset:m.textOffset,
          blockIds:m.blockIds,
          customOrder:m.customOrder
        },
        created:m.timestamp,
        updated:Date.now(),
        chapter:m.chapter||'',
        block:m.blockId||''
      })

  private save(target?: Mark, autoSync = !!target){
    if(!this.initialized)return Promise.resolve()
    if(target){
      const annotation=this.toAnnotation(cloneStorageValue(target))
      const onCommit=autoSync&&target.type!=='bookmark' ? ()=>void this.queueAutoSync(target) : undefined
      this.persistenceQueue=trackPending(this.persistenceQueue.catch(()=>undefined).then(async()=>{
        await (await db()).saveAnnotation(annotation, onCommit)
        this.dirty=false
      }))
      this.persistenceQueue.catch(e=>console.error('[Mark]',e))
      return this.persistenceQueue
    }
    if(!this.dirty)return this.persistenceQueue
    const annotations=this.marks.map(mark=>this.toAnnotation(cloneStorageValue(mark)))
    const types=Array.from(new Set(annotations.map(a=>a.type))) as AnnotationType[]
    if(!types.length)return this.persistenceQueue
    this.persistenceQueue=trackPending(this.persistenceQueue.catch(()=>undefined).then(async()=>{
      await (await db()).saveAnnotations(this.bookUrl, types, annotations)
      this.dirty=false
      this.notifyMarks()
    }))
    this.persistenceQueue.catch(e=>console.error('[Mark]',e))
    return this.persistenceQueue
  }

  /** 等待已登记的标注操作持久化。 */
  private async saveNow(){await this.persistenceQueue}

  private add(m:Partial<Mark>, dirty=false):Mark{
    const mark:Mark={id:m.id||`${m.type}-${Date.now()}-${Math.random().toString(36).slice(2,9)}`,format:this.format,type:m.type!,timestamp:Date.now(),...m,tags:normalizeTags(m.tags)}as Mark
    if(!mark.chapter&&mark.type!=='bookmark'){
      const loc=this.reader?.getView?.()?.lastLocation||this.view?.lastLocation
      mark.chapter=loc?.tocItem?.label||loc?.tocItem?.title||loc?.label||''
    }
    this.marks.push(mark)
    this.marksMap.set(mark.id,mark)
    this.markIndex=null
    this.dirty ||= dirty
    return mark
  }

  private marksBySection(index:number){
    if(!this.markIndex){
      this.markIndex=new Map()
      this.marks.forEach(m=>{
        if(m.type==='bookmark'||!m.cfi)return
        try{
          const i=this.view.resolveCFI(m.cfi).index
          const bucket=this.markIndex!.get(i)
          if(bucket)bucket.push(m)
          else this.markIndex!.set(i,[m])
        }catch{}
      })
    }
    return this.markIndex.get(index) || []
  }

  private async locMeta(cfi?:string){
    const view=this.reader?.getView?.()||this.view,loc=view?.lastLocation||this.reader?.getLocation?.()
    const [toc,progress]=cfi?await Promise.all([Promise.resolve(view?.getTOCItemOf?.(cfi)).catch(()=>null),Promise.resolve(view?.getCFIProgress?.(cfi)).catch(()=>null)]):[loc?.tocItem,null]
    return{chapter:toc?.label||toc?.title||loc?.tocItem?.label||loc?.tocItem?.title||loc?.label||'',progress:Math.round(((progress?.fraction??loc?.fraction)||0)*100)}
  }

  /** 删除标注（内存+数据库） */
  private async del(id:string):Promise<boolean>{
    const idx=this.marks.findIndex(m=>m.id===id)
    if(idx<0)return false
    this.marks.splice(idx,1)
    this.marksMap.delete(id)
    this.markIndex=null
    // 先完成本地删除，持久化沿用现有队列后台执行，避免阅读器 UI 被存储 API 阻塞。
    this.persistenceQueue=trackPending(this.persistenceQueue.catch(()=>undefined).then(()=>removeAnnotation(id,this.bookUrl)).then(()=>{}))
    this.persistenceQueue.catch(e=>console.error('[Mark] del:',e))
    return true
  }

  private async loadCalibre(){
    try{
      const calibre=await this.view?.book?.getCalibreBookmarks?.()
      if(!calibre)return
      for(const obj of calibre){
        const existing=this.marks.find(m=>m.type==='bookmark'&&m.cfi===obj.start_cfi)
        if(obj.type==='bookmark'&&obj.start_cfi&&!existing)this.add({type:'bookmark',format:'epub',cfi:obj.start_cfi,title:obj.title||obj.notes||'书签'},true)
        else if(obj.type==='highlight'){
          const{fromCalibreHighlight}=await import('foliate-js/epubcfi.js')as any
          const cfi=fromCalibreHighlight(obj)
          const existing=this.marks.find(m=>m.cfi===cfi)
          if(!existing)this.add({type:obj.notes?'note':'highlight',format:'epub',cfi,color:obj.style?.which||'yellow',note:obj.notes},true)
        }
      }
      await this.save()
    }catch(e){console.error('[Mark]',e)}
  }

  private setupListeners(){
    if(!this.view)return
    this.view.addEventListener('create-overlay',((e:CustomEvent)=>{
      for(const m of this.marksBySection(e.detail.index))void this.drawMark(m)
    })as EventListener)
    this.view.addEventListener('draw-annotation',((e:CustomEvent)=>{
      const{draw,annotation,range}=e.detail
      const m=this.marks.find(mark=>mark.cfi===annotation.value)
      const color=getColorBg(m?.color)
      const style=m?.style||'highlight'
      // EPUB支持的样式：highlight, underline, outline, squiggly
      // PDF新增样式映射到EPUB已有样式
      const styleMap:Record<string,string>={dotted:'underline',dashed:'underline',double:'underline'}
      const epubStyle=m?.flashcard?'mask':(style==='mask'?'highlight':(styleMap[style]||style))
      const fc=m?.flashcard
      const fcCloze=fc?.kind==='cloze'&&typeof fc.clozeText==='string'?Array.from(fc.clozeText.matchAll(/==([^=\n]+)==/g),(x:any)=>x[1]):undefined
      const fcLabel=fc&&(fc.kind==='qa'||fc.kind==='heading')?(fc.front||(fc.kind==='heading'?'标题卡':'问答卡')):undefined
      const styles={underline:[Overlayer.underline,{color,width:2}],outline:[Overlayer.outline,{color,width:3}],squiggly:[Overlayer.squiggly,{color,width:2}],highlight:[Overlayer.highlight,{color}],mask:[drawMask,{revealed:!!(m&&this.revealedMasks.has(m.id)),range,cloze:fcCloze,label:fcLabel,kind:fc?.kind}]}
      const[fn,opts]=styles[epubStyle]||styles.highlight
      draw(fn,opts)
      if((m?.note||m?.flashcard)&&range)this.registerDocMark(range,m)
    })as EventListener)
  }

  private registerDocMark(range:Range,mark:Mark){
    const doc=range.startContainer.ownerDocument
    if(!doc)return
    let bucket=this.docRanges.get(doc)
    if(!bucket){
      bucket=new Map()
      this.docRanges.set(doc,bucket)
      let raf=0
      const hide=()=>{this.noteTooltipTimer=window.setTimeout(()=>{this.noteTooltip&&hideTooltip(this.noteTooltip)},100)}
      doc.addEventListener('mousemove',((e:MouseEvent)=>{
        if(raf)return
        raf=window.requestAnimationFrame(()=>{
          raf=0
          const entries=this.docRanges.get(doc)
          if(!entries?.size)return
          let hit:{mark:Mark;rect:DOMRect}|null=null
          for(const entry of entries.values()){
            if(!entry.mark.note)continue
            const rect=Array.from(entry.range.getClientRects()).find(r=>e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)
            if(rect){hit={mark:entry.mark,rect};break}
          }
          if(!hit)return hide()
          window.clearTimeout(this.noteTooltipTimer)
          const tip=this.ensureNoteTooltip()
          if(this.noteTooltipMarkId===hit.mark.id&&tip.style.display==='block'&&tip.style.opacity==='1')return
          if(this.noteTooltipMarkId!==hit.mark.id){
            this.noteTooltipMarkId=hit.mark.id
            const m=hit.mark,isVocab=m.color==='purple',isMask=!!m.flashcard&&m.style==='mask',themeColor=getNoteColor(m.color)
            const quote=!isMask&&m.text?`<div style="margin-bottom:6px;padding:2px 0 2px 8px;border-left:3px solid ${themeColor};font-size:12px;color:var(--b3-theme-on-surface-variant);line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${formatTooltipHtml(m.text)}</div>`:''
            const body=`<div style="padding:8px 10px;max-height:240px;overflow-y:auto">${quote}<div style="padding:5px 8px;border-radius:6px;background:color-mix(in srgb,var(--b3-theme-on-surface) 4.5%,transparent);font-size:12.5px;line-height:1.55;color:var(--b3-theme-on-surface);word-break:break-word">${formatTooltipHtml(m.note||'')}</div></div>`
            const ts=new Date(m.timestamp).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
            tip.innerHTML=createTooltip({icon:isMask?'#lucide-sparkles':isVocab?'#iconLanguage':'#lucide-map-pin-pen',iconColor:isMask?'var(--b3-theme-primary)':themeColor,title:isMask?'备注':isVocab?'词典':'笔记',content:body,id:ts})
          }
          const iframe=doc.defaultView?.frameElement as HTMLIFrameElement|null
          const ir=iframe?.getBoundingClientRect()
          showTooltip(tip,(ir?.left||0)+hit.rect.right,(ir?.top||0)+hit.rect.bottom+8)
        })
      }) as EventListener,{passive:true})
      doc.addEventListener('mouseleave',hide)
      doc.addEventListener('contextmenu',((e:MouseEvent)=>{
        const entries=this.docRanges.get(doc)
        if(!entries?.size)return
        for(const entry of entries.values()){
          if(!entry.mark.flashcard)continue
          const hit=Array.from(entry.range.getClientRects()).find(r=>e.clientX>=r.left-4&&e.clientX<=r.right+4&&e.clientY>=r.top-4&&e.clientY<=r.bottom+4)
          if(hit){
            e.preventDefault();e.stopPropagation();e.stopImmediatePropagation()
            const iframe=doc.defaultView?.frameElement as HTMLIFrameElement|null
            const ir=iframe?.getBoundingClientRect()
            const x=ir?(e.clientX>ir.width?e.clientX%ir.width:e.clientX)+ir.left:e.clientX
            const y=ir?e.clientY+ir.top:e.clientY
            window.dispatchEvent(new CustomEvent('sireader:edit-flashcard-mark',{detail:{mark:entry.mark,bookUrl:this.bookUrl,x,y}}))
            return
          }
        }
      }) as EventListener,true)
    }
    bucket.set(mark.id,{range,mark})
  }

  private ensureNoteTooltip(){
    if(this.noteTooltip)return this.noteTooltip
    const el=window.document.createElement('div')
    el.style.cssText='position:fixed;display:none;width:312px;max-width:calc(100vw - 20px);background:linear-gradient(180deg,color-mix(in srgb,var(--b3-theme-background) 96%,white),var(--b3-theme-background));border:1px solid color-mix(in srgb,var(--b3-border-color) 92%,transparent);border-radius:8px;box-shadow:0 10px 28px #0002,0 2px 8px #0001;color:var(--b3-theme-on-surface);z-index:99999;pointer-events:auto;overflow:hidden'
    el.onmouseenter=()=>window.clearTimeout(this.noteTooltipTimer)
    el.onmouseleave=()=>{this.noteTooltipTimer=window.setTimeout(()=>hideTooltip(el),100)}
    window.document.body.appendChild(el)
    this.noteTooltip=el
    return el
  }

  private async createMark(fields:Partial<Mark>,opts:{autoSync?:boolean;awaitSave?:boolean;draw?:boolean}={}):Promise<Mark>{
    const m=this.add(fields,true)
    this.undoStack.push({...m})
    if(this.undoStack.length>10)this.undoStack.shift()
    if(opts.draw!==false)await this.drawMark(m)
    const saved=this.save(m,opts.autoSync??true)
    if(opts.awaitSave)await saved
    this.notifyMarks()
    return m
  }

  async addHighlight(loc:string|number,text:string,color:HighlightColor,style:MarkStyle='highlight',rects?:any[],textOffset?:number,tags?:string[],extra?:Partial<Mark>):Promise<Mark>{
    return this.createMark({type:'highlight',...(typeof loc==='string'?await this.locMeta(loc):{}),[typeof loc==='string'?'cfi':'section']:loc,text,color,style,rects,textOffset,tags,...extra},{autoSync:!extra?.blockId})
  }

  async addNote(loc:string|number,note:string,text:string,color:HighlightColor,style:MarkStyle,rects?:any[],textOffset?:number,tags?:string[]):Promise<Mark>{
    return this.createMark({type:'note',...(typeof loc==='string'?await this.locMeta(loc):{}),[typeof loc==='string'?'cfi':'section']:loc,text,note,color,style,rects,textOffset,tags})
  }

  private async tryAutoSync(m:Mark){
    if(m.type==='bookmark')return
    try{
      const{syncMark}=await import('@/marks/copy')
      await syncMark(m,{bookUrl:this.bookUrl,isPdf:false,reader:this.reader,marks:this})
    }catch(e){console.error('[AutoSync]',e)}
  }

  async updateMark(keyOrMark:string|any,updates?:Partial<Mark>):Promise<boolean>{
    if(typeof keyOrMark==='object'&&keyOrMark?.type)keyOrMark=keyOrMark.id
    const m=this.marksMap.get(keyOrMark)
    if(!m)return false
    Object.assign(m,updates)
    m.tags=normalizeTags(m.tags)
    this.markIndex=null
    this.dirty=true
    if(m.cfi){
      await this.view?.deleteAnnotation?.({value:m.cfi}).catch(()=>{})
      await this.drawMark(m)
    }
    const contentChanged=Object.keys(updates||{}).some(k=>!['blockId','blockIds','insertedAt','customOrder'].includes(k))
    void this.save(m, contentChanged)
    this.notifyMarks()
    return true
  }

  /** 删除标注 */
  async deleteMark(idOrKey:string|any):Promise<boolean>{
    if(typeof idOrKey==='object'&&idOrKey?.type)idOrKey=idOrKey.id
    const m=this.marksMap.get(idOrKey)
    if(!m||!await this.del(m.id))return false
    if(m.cfi)await this.view?.deleteAnnotation?.({value:m.cfi}).catch(()=>{})
    this.revealedMasks.delete(m.id)
    if(this.noteTooltipMarkId===m.id&&this.noteTooltip){hideTooltip(this.noteTooltip);this.noteTooltipMarkId=''}
    this.view?.renderer?.getContents?.()?.forEach(({doc}:any)=>{this.docRanges.get(doc)?.delete(m.id)})
    this.notifyMarks()
    // 思源块同步不应阻塞阅读器 UI；本地标注和高亮先完成删除。
    void this.queueAutoSyncDelete(m)
    return true
  }

  async addBookmark(loc?:string|number,title?:string):Promise<Mark>{
    const l=this.view?.lastLocation||this.reader?.getLocation?.()
    const useLoc=loc||(l?.cfi||l?.index)
    if(this.marks.some(m=>m.type==='bookmark'&&(m.cfi===useLoc||m.page===useLoc||m.section===useLoc)))throw new Error(t('bookmarkExists','已有书签'))
    return this.createMark({type:'bookmark',format:this.format,[typeof useLoc==='string'?'cfi':'section']:useLoc,title:title||l?.tocItem?.label||l?.label||t('chapterNumberLabel','第{n}章',{n:(useLoc||0)+1}),progress:Math.round((l?.fraction||0)*100)},{autoSync:false,awaitSave:true,draw:false})
  }

  /** 删除书签 */
  async deleteBookmark(id:string):Promise<boolean>{if(!await this.del(id))return false;this.notifyMarks();return true}
  
  /** 切换书签 */
  async toggleBookmark(loc?:string|number,title?:string):Promise<boolean>{
    const l=this.view?.lastLocation||this.reader?.getLocation?.()
    const useLoc=loc||(l?.cfi||l?.index)
    const existing=this.marks.find(m=>m.type==='bookmark'&&(m.cfi===useLoc||m.page===useLoc||m.section===useLoc))
    if(existing){await this.deleteBookmark(existing.id);return false}
    await this.addBookmark(useLoc,title)
    return true
  }

  hasBookmark(loc?:string|number):boolean{
    const l=this.view?.lastLocation||this.reader?.getLocation?.()
    const useLoc=loc||(l?.cfi||l?.index)
    return this.marks.some(m=>m.type==='bookmark'&&(m.cfi===useLoc||m.page===useLoc||m.section===useLoc))
  }
  
  isMaskRevealed=(id:string)=>this.revealedMasks.has(id)

  async toggleMask(mark:Mark):Promise<boolean>{
    if(!mark?.id||!mark.cfi)return false
    if(this.revealedMasks.has(mark.id))this.revealedMasks.delete(mark.id)
    else this.revealedMasks.add(mark.id)
    await this.view?.deleteAnnotation?.({value:mark.cfi}).catch(()=>{})
    await this.drawMark(mark)
    return this.revealedMasks.has(mark.id)
  }

  getBookmarks=()=>this.marks.filter(m=>m.type==='bookmark').sort((a,b)=>(a.progress||0)-(b.progress||0))
  getAnnotations=(color?:HighlightColor)=>{const m=this.marks.filter(m=>m.type==='highlight'||m.type==='note');return color?m.filter(m=>m.color===color):m}
  getNotes=()=>this.marks.filter(m=>m.type==='note')
  getAll=()=>[...this.marks]
  async addImageMark(src:string,_text:string,cfi?:string,note='',tags?:string[]):Promise<Mark>{
    const loc=this.view?.lastLocation||this.reader?.getLocation?.(),useCfi=cfi||loc?.cfi||''
    return this.createMark({type:'note',format:'epub',...(await this.locMeta(useCfi)),cfi:useCfi,text:'',note,image:src,tags},{awaitSave:true})
  }

  private queueAutoSync(m:Mark){
    this.autoSyncQueue=this.autoSyncQueue.catch(()=>undefined).then(()=>this.tryAutoSync(m))
    return trackPending(this.autoSyncQueue)
  }

  private queueAutoSyncDelete(m:Mark){
    this.autoSyncQueue=this.autoSyncQueue.catch(()=>undefined).then(async()=>{
      if(m.type==='bookmark')return
      try{await(await import('@/marks/copy')).syncMarkOnDelete(m)}catch(e){console.error('[DeleteBlock]',e)}
    })
    return trackPending(this.autoSyncQueue)
  }
  undo=async()=>{
    const m=this.undoStack.pop()
    if(m){await this.deleteMark(m.id);return}
  }
  
  async goTo(m:Mark){
    const d={cfi:m.cfi||`section-${m.section}`,id:m.id,bookUrl:(this as any).bookUrl}
    window.dispatchEvent(new CustomEvent('sireader:goto',{detail:d}))
  }

  async destroy(){
    window.clearTimeout(this.noteTooltipTimer)
    this.noteTooltip?.remove()
    this.noteTooltip=null
    await this.saveNow()
    await this.autoSyncQueue
    await this.saveNow()
    this.marks=[]
    this.marksMap.clear()
  }
}

export const createMarkManager=(cfg:MarkManagerConfig)=>new MarkManager(cfg)
export type{Mark,HighlightColor,MarkStyle,MarkType}
