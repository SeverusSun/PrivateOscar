/**
 * Top 榜的类别定义。
 *
 * 类别分三组，界面上分组展示、互相独立：
 * - 类型：影片题材（原有 17 个，社区统计只按这一组展开，避免统计页被导演撑爆）
 * - 主题：「关于春天」这类主观主题，不做影片过滤
 * - 导演：按导演姓名过滤候选影片
 *
 * 只有「导演」组会过滤候选影片，其余组只是给榜单起标题。
 */

export type TopCategoryTuple = readonly [key: string, name: string]

/** 类型：原有 17 个题材类别 */
export const TOP_CATEGORIES = [
  ['best', '最佳'], ['favorite', '最爱'], ['director', '导演'], ['actor', '男演'], ['actress', '女演'],
  ['science-fiction', '科幻'], ['drama', '剧情'], ['romance', '爱情'], ['family', '家庭'], ['thriller', '惊悚'],
  ['fantasy', '奇幻'], ['comedy', '喜剧'], ['history', '历史'], ['war', '战争'], ['musical', '歌舞'],
  ['lgbtq', '同性'], ['animation', '动画'],
] as const

/** 主题：主观命题，不参与影片过滤 */
export const TOP_THEME_CATEGORIES = [
  ['about-spring', '关于春天'], ['about-summer', '关于夏天'], ['about-autumn', '关于秋天'], ['about-winter', '关于冬天'],
  ['about-sea', '关于大海'], ['about-growth', '关于成长'], ['about-snow', '关于雪'], ['about-death', '关于死亡'],
  ['about-youth', '关于青春'], ['about-childhood', '关于童年'], ['about-solitude', '关于孤独'], ['about-love', '关于爱情'],
  ['about-friendship', '关于友情'], ['about-time', '关于时间'], ['about-memory', '关于记忆'], ['about-dream', '关于梦境'],
  ['about-city', '关于城市'], ['about-hometown', '关于故乡'], ['about-journey', '关于旅途'], ['about-night', '关于夜晚'],
  ['about-rain', '关于雨'], ['about-forest', '关于森林'], ['about-river', '关于河流'], ['about-animal', '关于动物'],
  ['about-music', '关于音乐'], ['about-cinema', '关于电影'], ['about-letter', '关于书信'], ['about-food', '关于食物'],
  ['about-farewell', '关于告别'], ['about-freedom', '关于自由'],
] as const

/**
 * 导演按国籍分区：用于评选页「Top 类别 · 导演」的小类展示与候选影片过滤。
 * 这里同时是导演类别清单的唯一来源，TOP_DIRECTOR_CATEGORIES 由它展开，
 * 避免新增导演时两处清单不一致。
 * 双国籍导演按其最常被标注的国籍归类：诺兰 → 英国，希区柯克 → 英国，戈达尔 → 法国，瓦尔达 → 法国，
 * 卡梅隆 → 加拿大，蔡明亮 → 马来西亚（生于马来西亚，常驻台湾）。
 */
export const TOP_DIRECTOR_NATIONALITY_GROUPS: readonly { nationality: string; items: readonly TopCategoryTuple[] }[] = [
  {
    nationality: '美国',
    items: [
      ['director-kubrick', '斯坦利·库布里克'], ['director-fincher', '大卫·芬奇'], ['director-lynch', '大卫·林奇'],
      ['director-tarantino', '昆汀·塔伦蒂诺'], ['director-scorsese', '马丁·斯科塞斯'], ['director-spielberg', '史蒂文·斯皮尔伯格'],
      ['director-coppola', '弗朗西斯·福特·科波拉'], ['director-wes-anderson', '韦斯·安德森'], ['director-pta', '保罗·托马斯·安德森'],
      ['director-coen', '科恩兄弟'], ['director-lucas', '乔治·卢卡斯'], ['director-woody-allen', '伍迪·艾伦'],
      ['director-welles', '奥逊·威尔斯'], ['director-wilder', '比利·怀尔德'], ['director-eastwood', '克林特·伊斯特伍德'],
      ['director-ford', '约翰·福特'], ['director-lumet', '西德尼·吕美特'],
    ],
  },
  {
    nationality: '英国',
    items: [
      ['director-nolan', '克里斯托弗·诺兰'], ['director-scott', '雷德利·斯科特'],
      ['director-hitchcock', '阿尔弗雷德·希区柯克'], ['director-ritchie', '盖·里奇'],
      ['director-chaplin', '查理·卓别林'], ['director-boyle', '丹尼·博伊尔'],
    ],
  },
  {
    nationality: '法国',
    items: [
      ['director-godard', '让-吕克·戈达尔'], ['director-varda', '阿涅斯·瓦尔达'],
      ['director-truffaut', '弗朗索瓦·特吕弗'], ['director-rohmer', '埃里克·侯麦'], ['director-bresson', '罗伯特·布列松'],
      ['director-resnais', '阿兰·雷乃'], ['director-besson', '吕克·贝松'],
    ],
  },
  {
    nationality: '意大利',
    items: [
      ['director-fellini', '费德里科·费里尼'], ['director-antonioni', '米开朗基罗·安东尼奥尼'],
      ['director-leone', '塞尔吉奥·莱昂内'], ['director-bertolucci', '贝纳尔多·贝托鲁奇'],
      ['director-rossellini', '罗伯托·罗西里尼'], ['director-desica', '维托里奥·德·西卡'], ['director-tornatore', '朱塞佩·托纳多雷'],
    ],
  },
  {
    nationality: '德国',
    items: [
      ['director-fassbinder', '赖纳·维尔纳·法斯宾德'], ['director-herzog', '维尔纳·赫尔佐格'], ['director-wenders', '维姆·文德斯'],
    ],
  },
  {
    nationality: '波兰',
    items: [['director-kieslowski', '克日什托夫·基耶斯洛夫斯基'], ['director-polanski', '罗曼·波兰斯基']],
  },
  { nationality: '瑞典', items: [['director-bergman', '英格玛·伯格曼']] },
  { nationality: '俄罗斯', items: [['director-tarkovsky', '安德烈·塔可夫斯基']] },
  { nationality: '奥地利', items: [['director-haneke', '迈克尔·哈内克']] },
  { nationality: '丹麦', items: [['director-von-trier', '拉斯·冯·提尔']] },
  {
    nationality: '西班牙',
    items: [['director-almodovar', '佩德罗·阿莫多瓦'], ['director-bunuel', '路易斯·布努埃尔']],
  },
  {
    nationality: '比利时',
    items: [['director-akerman', '香特尔·阿克曼'], ['director-dardenne', '达内兄弟']],
  },
  { nationality: '希腊', items: [['director-angelopoulos', '西奥·安哲罗普洛斯']] },
  {
    nationality: '日本',
    items: [
      ['director-kurosawa', '黑泽明'], ['director-ozu', '小津安二郎'], ['director-mizoguchi', '沟口健二'], ['director-kon', '今敏'],
      ['director-miyazaki', '宫崎骏'], ['director-kitano', '北野武'], ['director-koreeda', '是枝裕和'],
      ['director-naruse', '成濑巳喜男'], ['director-oshima', '大岛渚'],
      ['director-shinkai', '新海诚'], ['director-iwai', '岩井俊二'], ['director-yamada', '山田洋次'],
    ],
  },
  {
    nationality: '韩国',
    items: [
      ['director-bong', '奉俊昊'], ['director-park', '朴赞郁'], ['director-lee-chang-dong', '李沧东'],
      ['director-hong-sang-soo', '洪常秀'], ['director-kim-ki-duk', '金基德'], ['director-im-kwon-taek', '林权泽'],
    ],
  },
  {
    nationality: '中国',
    items: [
      ['director-zhang-yimou', '张艺谋'], ['director-chen-kaige', '陈凯歌'], ['director-jia', '贾樟柯'],
      ['director-lou-ye', '娄烨'], ['director-jiang-wen', '姜文'], ['director-xie-jin', '谢晋'], ['director-fei-mu', '费穆'],
      ['director-ning-hao', '宁浩'], ['director-xu-zheng', '徐峥'], ['director-lu-chuan', '陆川'], ['director-feng-xiaogang', '冯小刚'],
    ],
  },
  {
    nationality: '中国香港',
    items: [
      ['director-wong-kar-wai', '王家卫'], ['director-ann-hui', '许鞍华'], ['director-johnnie-to', '杜琪峰'],
      ['director-tsui-hark', '徐克'], ['director-john-woo', '吴宇森'], ['director-stephen-chow', '周星驰'],
    ],
  },
  {
    nationality: '中国台湾',
    items: [['director-yang', '杨德昌'], ['director-hou', '侯孝贤'], ['director-ang-lee', '李安'], ['director-wei-te-sheng', '魏德圣']],
  },
  { nationality: '马来西亚', items: [['director-tsai', '蔡明亮']] },
  { nationality: '泰国', items: [['director-apichatpong', '阿彼察邦·韦拉斯哈古']] },
  { nationality: '印度', items: [['director-ray', '萨蒂亚吉特·雷伊']] },
  {
    nationality: '伊朗',
    items: [['director-kiarostami', '阿巴斯·基亚罗斯塔米'], ['director-farhadi', '阿斯哈·法哈蒂'], ['director-panahi', '贾法·帕纳西']],
  },
  {
    nationality: '加拿大',
    items: [['director-villeneuve', '丹尼斯·维伦纽瓦'], ['director-cronenberg', '大卫·柯南伯格'], ['director-cameron', '詹姆斯·卡梅隆']],
  },
  {
    nationality: '墨西哥',
    items: [['director-cuaron', '阿方索·卡隆'], ['director-del-toro', '吉尔莫·德尔·托罗'], ['director-inarritu', '亚历杭德罗·冈萨雷斯·伊纳里图']],
  },
  { nationality: '新西兰', items: [['director-jackson', '彼得·杰克逊']] },
]

/** 导演：按导演姓名过滤候选影片；由上面的国籍分组展开，保证两处清单一致 */
export const TOP_DIRECTOR_CATEGORIES: readonly TopCategoryTuple[] = TOP_DIRECTOR_NATIONALITY_GROUPS.flatMap((group) => group.items)

/** 三组类别，界面按此顺序分组展示 */
export const TOP_CATEGORY_GROUPS = [
  { key: 'genre', label: '类型', items: TOP_CATEGORIES },
  { key: 'theme', label: '主题', items: TOP_THEME_CATEGORIES },
  { key: 'director', label: '导演', items: TOP_DIRECTOR_CATEGORIES },
] as const

/** 全部内置类别（类型/主题/导演），用于判断某个名称是否为自定义类别 */
export const ALL_TOP_CATEGORIES: readonly TopCategoryTuple[] = [
  ...TOP_CATEGORIES,
  ...TOP_THEME_CATEGORIES,
  ...TOP_DIRECTOR_CATEGORIES,
]

const DIRECTOR_NAMES = new Set<string>(TOP_DIRECTOR_CATEGORIES.map(([, name]) => normalizeName(name)))
const THEME_NAMES = new Set<string>(TOP_THEME_CATEGORIES.map(([, name]) => name))

/** 去掉间隔号、空白与大小写差异，便于比较人名 */
export function normalizeName(value: string): string {
  return value.replace(/[·・\s\-‐–—]/g, '').toLowerCase()
}

export type TopCategoryKind = 'genre' | 'theme' | 'director' | 'custom'

/** 判断类别属于哪一组（不在内置清单里即为自定义） */
export function topCategoryKind(name: string): TopCategoryKind {
  if (TOP_CATEGORIES.some(([, itemName]) => itemName === name)) return 'genre'
  if (THEME_NAMES.has(name)) return 'theme'
  if (DIRECTOR_NAMES.has(normalizeName(name))) return 'director'
  return 'custom'
}

export interface CategoryMatchableMovie {
  directors?: ({ name?: string | null } | string)[]
}

/**
 * 该影片是否属于某个 Top 类别。
 * 只有导演类别会过滤；其余类别（类型、主题、自定义）一律返回 true。
 */
export function movieMatchesTopCategory(name: string, movie: CategoryMatchableMovie): boolean {
  const kind = topCategoryKind(name)
  if (kind === 'director') {
    const target = normalizeName(name)
    return (movie.directors ?? []).some((director) => {
      const directorName = typeof director === 'string' ? director : (director?.name ?? '')
      return normalizeName(directorName) === target
    })
  }
  return true
}
