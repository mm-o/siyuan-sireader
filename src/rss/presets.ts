import type { RssFetchMode, RssViewType } from './types'

export interface RssPresetFeed {
  title: string
  url: string
  group: string
  desc: string
  viewType?: RssViewType
  fetchMode?: RssFetchMode
}

export const RSS_PRESET_FEEDS: RssPresetFeed[] = [
  // 技术博客
  {
    title: '阮一峰的网络日志',
    url: 'https://www.ruanyifeng.com/blog/atom.xml',
    group: '技术',
    desc: '科技爱好者周刊与技术长文（Atom）',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: '酷壳 CoolShell',
    url: 'https://coolshell.cn/feed',
    group: '技术',
    desc: '深度编程技术与系统架构文章',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: '美团技术团队',
    url: 'https://tech.meituan.com/feed/',
    group: '技术',
    desc: '后端、前端、算法与工程实践',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: '云风的 BLOG',
    url: 'https://blog.codingnow.com/atom.xml',
    group: '技术',
    desc: '游戏引擎、Lua 与系统底层思考',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: '张鑫旭-鑫空间',
    url: 'https://www.zhangxinxu.com/wordpress/feed/',
    group: '技术',
    desc: 'CSS 与前端交互深度解析',
    viewType: 'article',
    fetchMode: 'auto',
  },

  // 效率与数码
  {
    title: '少数派 sspai',
    url: 'https://sspai.com/feed',
    group: '效率',
    desc: '数字生活、软件评测与高效工作流',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: '小众软件',
    url: 'https://www.appinn.com/feed/',
    group: '效率',
    desc: '发现免费、小巧、实用的好软件',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: '异次元软件世界',
    url: 'https://www.iplaysoft.com/feed',
    group: '效率',
    desc: '软件推荐、效率工具与数码攻略',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: '爱范儿 ifanr',
    url: 'https://www.ifanr.com/feed',
    group: '效率',
    desc: '新锐数码硬件与消费科技观察',
    viewType: 'article',
    fetchMode: 'auto',
  },

  // 科技资讯
  {
    title: 'Solidot',
    url: 'https://www.solidot.org/index.rss',
    group: '资讯',
    desc: '开源社区与极客科技快讯',
    viewType: 'social',
    fetchMode: 'auto',
  },
  {
    title: '36氪',
    url: 'https://36kr.com/feed',
    group: '资讯',
    desc: '科技创投、AI 与商业深度报道',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: 'IT之家',
    url: 'https://www.ithome.com/rss/',
    group: '资讯',
    desc: '实时科技与数码资讯',
    viewType: 'article',
    fetchMode: 'auto',
  },

  // 文化与阅读
  {
    title: '机核 GCORES',
    url: 'https://www.gcores.com/rss',
    group: '文化',
    desc: '游戏、文化长图文与播客',
    viewType: 'media',
    fetchMode: 'auto',
  },
  {
    title: '知乎每日精选',
    url: 'https://www.zhihu.com/rss',
    group: '文化',
    desc: '知乎高赞精选问答与长文',
    viewType: 'article',
    fetchMode: 'auto',
  },

  // 英文精选（查词 / 翻译 / 全文抽取）
  {
    title: 'Hacker News',
    url: 'https://hnrss.org/frontpage',
    group: 'English',
    desc: 'Top tech & startup discussions',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: 'CSS-Tricks',
    url: 'https://css-tricks.com/feed/',
    group: 'English',
    desc: 'Frontend articles with code & demos',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: 'Smashing Magazine',
    url: 'https://www.smashingmagazine.com/feed/',
    group: 'English',
    desc: 'Web design, UX & frontend engineering',
    viewType: 'article',
    fetchMode: 'auto',
  },
  {
    title: "Simon Willison's Weblog",
    url: 'https://simonwillison.net/atom/everything/',
    group: 'English',
    desc: 'AI, LLM engineering & Python notes',
    viewType: 'article',
    fetchMode: 'auto',
  },
]
