(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 1) => Number(n).toFixed(d).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");

  // --- Global App State ---
  let DRUG_INDEX = [];
  let META = null;
  let TOPICS = [];
  const SHARD_CACHE = {};

  // Patient Parameters (Adult >= 18 yr)
  const pt = {
    age: 65,
    sex: "M",
    weight: 70,
    height: 170,
    scr: 1.0,
    liver: "normal",
    dialysis: "none",
    preg: false,
  };

  // Formulary Filters
  let activeAtc1 = "ALL";
  let activeAtcPrefix = null;
  let activeAtcLabel = "";
  const activeFlags = new Set();
  let activeRoute = "";
  let drugQuery = "";
  let drugSort = "name";
  let drugPage = 1;
  const PAGE_SIZE = 48;

  // Topics Filters (UpToDate-Style 2-Level Browser)
  let LABS_INDEX = [];
  let LABS_META = null;
  const LAB_SHARD_CACHE = {};
  let activeLabPanel = "ALL";
  let labQuery = "";
  let labPage = 1;
  const LAB_PAGE_SIZE = 36;
  let currentModalLab = null;

  let TOPICS_META = null;
  const TOPIC_SHARD_CACHE = {};
  let activeTopicSpec = "ALL";
  let activeTopicSub = "ALL";
  let topicQuery = "";
  let topicPage = 1;
  const TOPIC_PAGE_SIZE = 36;

  // Favorites, Compare & Persistent ZH Translation Cache
  let favorites = new Set();
  let compareList = [];
  let zhCache = {};
  try {
    const f = JSON.parse(localStorage.getItem("cpa_adult_favs") || "[]");
    if (Array.isArray(f)) favorites = new Set(f);
    const c = JSON.parse(localStorage.getItem("cpa_adult_cmp") || "[]");
    if (Array.isArray(c)) compareList = c.slice(0, 3);
    const zc = JSON.parse(localStorage.getItem("cpa_zh_cache_v8") || "{}");
    if (zc && typeof zc === "object") zhCache = zc;
  } catch (_) {}

  // Modal & Language State ('zh' | 'en' | 'bi') — 100% local offline, ZERO external translation calls!
  let currentModalDrug = null;
  let currentModalTopic = null;
  let modalSectionFilter = "all";
  let displayLang = "zh";
  let lastFocusEl = null;
  try {
    const sl = localStorage.getItem("cpa_formulary_lang");
    if (sl === "zh" || sl === "en" || sl === "bi") displayLang = sl;
  } catch (_) {}

  const EXTRA_SECTIONS = [
    { key: "boxed_warning", icon: "🚨", title: "黑框警訊原文 (Boxed Warning)", cls: "safety", short: "黑框原文", narrative: true },
    { key: "contraindications", icon: "⛔", title: "禁忌症原文 (Contraindications)", cls: "safety", short: "禁忌原文", narrative: true },
    { key: "precautions", icon: "⚠️", title: "注意事項與警語 (Warnings & Precautions)", cls: "safety", short: "注意事項" },
    { key: "adult_dosing", icon: "💊", title: "成人劑量完整原文 (Adult Dosing)", cls: "eval", short: "劑量原文", narrative: true },
    { key: "renal_adj", icon: "🧪", title: "腎臟與透析調整原文 (Renal & Dialysis)", cls: "adj", short: "腎調原文", narrative: true },
    { key: "hepatic_adj", icon: "🫀", title: "肝臟調整原文 (Hepatic Adjustment)", cls: "adj", short: "肝調原文", narrative: true },
    { key: "geriatric_obesity", icon: "👴", title: "高齡與肥胖考量 (Geriatric & Obesity)", cls: "adj", short: "高齡/肥胖", narrative: true },
    { key: "indications", icon: "🎯", title: "核准適應症與非核准用途 (Indications)", cls: "ok", short: "適應症" },
    { key: "adverse_effects", icon: "🩺", title: "不良反應 (Adverse Effects)", cls: "", short: "不良反應" },
    { key: "interactions", icon: "🔄", title: "藥物交互作用與代謝 (Drug Interactions & CYP)", cls: "", short: "交互作用" },
    { key: "pregnancy_lactation", icon: "🤱", title: "懷孕與哺乳安全 (Pregnancy & Lactation)", cls: "preg", short: "孕哺安全" },
    { key: "administration", icon: "💉", title: "給藥途徑、稀釋與調配 (Administration)", cls: "", short: "給藥調配" },
    { key: "monitoring", icon: "📊", title: "臨床監測與 TDM 指標 (Monitoring)", cls: "ok", short: "監測/TDM" },
    { key: "moa_pk", icon: "🧬", title: "藥理機轉與藥動學 (MOA & Pharmacokinetics)", cls: "", short: "機轉/PK" },
  ];

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // --- Fast Built-in Clinical Glossary Fallback (V2-B audited 22 rules) ---
  const QUICK_ZH_RULES = [
    [/\bnot\s+contraindicated\b/gi, "並非禁忌"],
    [/(?<!\bnot\s+)\bContraindicated\b/gi, "禁忌"],
    [/\bRenal impairment\b/gi, "腎功能不全"],
    [/\bAugmented renal clearance\b/gi, "腎臟廓清率增加（ARC）"],
    [/\bHepatic impairment\b/gi, "肝功能不全"],
    [/\bOlder adults?\b/gi, "高齡者"],
    [/\bHemodialysis\b(?!\s*[（(]HD[）)])/gi, "血液透析（HD）"],
    [/\bPeritoneal dialysis\b(?!\s*[（(]PD[）)])/gi, "腹膜透析（PD）"],
    [/\bContinuous renal replacement therapy\b(?!\s*[（(]CRRT[）)])/gi, "連續性腎臟替代療法（CRRT）"],
    [/\bProlonged intermittent renal replacement therapy\b(?!\s*[（(]PIRRT[）)])/gi, "延長型間歇性腎臟替代療法（PIRRT）"],
    [/\bDialysis\b/gi, "透析"],
    [/\bObesity\b/gi, "肥胖"],
    [/\bBoxed Warning\b/gi, "黑框警語"],
    [/\bInitially,\s*/gi, "起始時，"],
    [/\bInitial dose,\s*/gi, "起始劑量："],
    [/\bMaintenance dose,\s*/gi, "維持劑量："],
    [/\bMaintenance,\s*/gi, "維持期，"],
    [/\bonce daily\b/gi, "每日一次"],
    [/\btwice daily\b/gi, "每日兩次"],
    [/\b(?:three|3) times (?:a day|daily)\b/gi, "每日三次"],
    [/\b(?:four|4) times (?:a day|daily)\b/gi, "每日四次"],
    [/\bevery (\d+(?:\.\d+)?)\s*(?:to|–|-)\s*(\d+(?:\.\d+)?)\s*hours?\b/gi, "每 $1 至 $2 小時一次"],
    [/\bevery (\d+(?:\.\d+)?)\s*hours?\b/gi, "每 $1 小時一次"],
    [/\borally\b/gi, "口服"],
    [/\bintravenously\b/gi, "經靜脈給藥"],
  ];

  function hashKey(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h) ^ str.charCodeAt(i);
    return (h >>> 0).toString(36) + "_" + str.length;
  }

  function quickZhFallback(raw) {
    let t = String(raw || "");
    for (const [rx, rep] of QUICK_ZH_RULES) t = t.replace(rx, rep);
    return t;
  }

  function getCachedZh(raw) {
    if (!raw) return "";
    if (!/[a-zA-Z]{3,}/.test(raw)) return raw;
    const k = hashKey(raw);
    return zhCache[k] || null;
  }

  function saveZhCache() {
    try {
      const keys = Object.keys(zhCache);
      if (keys.length > 2500) {
        // Evict oldest 600 entries to stay well within localStorage quota
        for (let i = 0; i < 600; i++) delete zhCache[keys[i]];
      }
      localStorage.setItem("cpa_zh_cache_v8", JSON.stringify(zhCache));
    } catch (_) {}
  }

  // Deterministic Simplified -> Traditional Chinese Clinical Converter (V2-B 37-pair verified!)
  // Context-sensitive 1-to-many chars (制/干/复/发/后/系/里) are handled by phrase rules BEFORE char map!
  const S2T_PHRASES = [
    [/神经系统|神經係統/g, "神經系統"],
    [/係統/g, "系統"],
    [/关系/g, "關係"],
    [/血清[谷穀]浓?濃?度/g, "血清谷濃度"],
    [/制剂/g, "製劑"],
    [/口服片剂/g, "口服錠劑"],
    [/片剂|片劑/g, "錠劑"],
    [/混悬剂|混懸劑/g, "懸浮液"],
    [/药物相互作用|藥物相互作用/g, "藥物交互作用"],
    [/干扰|乾擾/g, "干擾"],
    [/干燥/g, "乾燥"],
    [/心力衰竭/g, "心臟衰竭"],
    [/按需使用/g, "視需要使用"],
    [/复发|複發/g, "復發"],
    [/重复/g, "重複"],
    [/恢复/g, "恢復"],
    [/复杂/g, "複雜"],
    [/头发|頭發/g, "頭髮"],
    [/发热/g, "發熱"],
    [/发生/g, "發生"],
    [/发作/g, "發作"],
    [/发展/g, "發展"],
    [/发现/g, "發現"],
    [/发烧/g, "發燒"],
    [/据报道|據報道/g, "曾有通報"],
    [/天后/g, "天後"],
    [/之后/g, "之後"],
    [/以后/g, "以後"],
    [/随后/g, "隨後"],
    [/给药后/g, "給藥後"],
    [/停药后/g, "停藥後"],
    [/餐后/g, "餐後"],
    [/术后/g, "術後"],
    [/产后/g, "產後"],
    [/透析后/g, "透析後"],
    [/機製/g, "機制"],
    [/控製/g, "控制"],
    [/限製/g, "限制"],
    [/抑製/g, "抑制"],
    [/藥物動力學\s+藥物動力學/g, "藥物動力學"],
  ];
  const S2T_FROM = "对于据报胶囊悬会现减综导致肾药疗监测浓应议严险压脉脏脑肿贫钙钾钠镁碱胆结颤动静输滤处医师诊断检验数标准围范间频续长缩调评选泽优荐避继维负达显过补联并发诱异轻终阶级类组织细霉虫体代谢浆粪泪盘产妇婴岁龄质积肤痒疱溃疡坏渗胀晕烦谵郁虑觉痹恶呕泻厌饮热战闷绞闭潴脓瘘狭窄扩张脱松软纤变竭损伤碍乱衡载蓄断赖顽难迁进转预归随访划规识证试队机双统计关风获权决项说书签适经节齿颈侧边缘层区点径术针颗贴雾喷涂冲稀释摇温湿号厂称码属态状况论则义盖采实执开启强缓抢顾观踪记录沟协帮导咨询问题审确认档储备删载隐换筛较仅极广为与从这无当将称给并让称该岁剂";
  const S2T_TO   = "對於據報膠囊懸會現減綜導致腎藥療監測濃應議嚴險壓脈臟腦腫貧鈣鉀鈉鎂鹼膽結顫動靜輸濾處醫師診斷檢驗數標準圍範間頻續長縮調評選澤優薦避繼維負達顯過補聯併發誘異輕終階級類組織細黴蟲體代謝漿糞淚盤產婦嬰歲齡質積膚癢皰潰瘍壞滲脹暈煩譫鬱慮覺痺噁嘔瀉厭飲熱戰悶絞閉瀦膿瘻狹窄擴張脫鬆軟纖變竭損傷礙亂衡載蓄斷賴頑難遷進轉預歸隨訪劃規識證試隊機雙統計關風獲權決項說書簽適經節齒頸側邊緣層區點徑術針顆貼霧噴塗沖稀釋搖溫濕號廠稱碼屬態狀況論則義蓋採實執開啟強緩搶顧觀蹤記錄溝協幫導諮詢問題審確認檔儲備刪載隱換篩較僅極廣為與從這無當將稱給併讓稱該歲劑";
  const S2T_MAP = {};
  for (let i = 0; i < S2T_FROM.length && i < S2T_TO.length; i++) {
    if (S2T_FROM[i] !== S2T_TO[i]) S2T_MAP[S2T_FROM[i]] = S2T_TO[i];
  }
  const S2T_EXTRA = {
    "个": "個", "为": "為", "与": "與", "专": "專", "业": "業", "两": "兩", "临": "臨", "主": "主",
    "义": "義", "习": "習", "买": "買", "乱": "亂", "争": "爭", "产": "產", "亲": "親", "亿": "億",
    "仅": "僅", "从": "從", "仓": "倉", "仪": "儀", "们": "們", "价": "價", "众": "眾", "优": "優",
    "会": "會", "伟": "偉", "传": "傳", "伤": "傷", "伦": "倫", "伪": "偽", "体": "體", "余": "餘",
    "侧": "側", "侦": "偵", "备": "備", "储": "儲", "儿": "兒", "兑": "兌", "党": "黨", "兰": "蘭",
    "关": "關", "兴": "興", "养": "養", "兽": "獸", "内": "內", "册": "冊", "军": "軍", "农": "農",
    "决": "決", "况": "況", "冻": "凍", "净": "淨", "准": "準", "凉": "涼", "减": "減", "几": "幾",
    "击": "擊", "划": "劃", "刘": "劉", "则": "則", "刚": "剛", "创": "創", "删": "刪", "别": "別",
    "剂": "劑", "剑": "劍", "剧": "劇", "劝": "勸", "办": "辦", "务": "務", "动": "動", "励": "勵",
    "劲": "勁", "劳": "勞", "势": "勢", "勋": "勳", "匀": "勻", "区": "區", "医": "醫", "华": "華",
    "协": "協", "单": "單", "卖": "賣", "卫": "衛", "却": "卻", "厂": "廠", "厅": "廳", "历": "歷",
    "厉": "厲", "压": "壓", "厌": "厭", "厕": "廁", "厢": "廂", "县": "縣", "参": "參", "双": "雙",
    "发": "發", "变": "變", "叙": "敘", "叠": "疊", "只": "隻", "叶": "葉", "号": "號", "叹": "嘆",
    "吓": "嚇", "吗": "嗎", "听": "聽", "启": "啟", "吴": "吳", "员": "員", "呛": "嗆", "响": "響",
    "哑": "啞", "哔": "嗶", "唤": "喚", "喷": "噴", "嘱": "囑", "团": "團", "园": "園", "困": "困",
    "围": "圍", "国": "國", "图": "圖", "圆": "圓", "圣": "聖", "场": "場", "坏": "壞", "块": "塊",
    "坚": "堅", "坛": "壇", "坝": "壩", "坠": "墜", "垫": "墊", "垦": "墾", "垒": "壘", "墙": "牆",
    "壮": "壯", "声": "聲", "壳": "殼", "壶": "壺", "处": "處", "复": "複", "够": "夠", "头": "頭",
    "夸": "誇", "夹": "夾", "夺": "奪", "奋": "奮", "奖": "獎", "奥": "奧", "妆": "妝", "妇": "婦",
    "妈": "媽", "娱": "娛", "婴": "嬰", "孙": "孫", "学": "學", "宁": "寧", "宝": "寶", "实": "實",
    "宠": "寵", "审": "審", "宪": "憲", "宫": "宮", "宽": "寬", "宾": "賓", "对": "對", "寻": "尋",
    "导": "導", "寿": "壽", "将": "將", "尔": "爾", "尘": "塵", "尝": "嘗", "尧": "堯", "尴": "尷",
    "尸": "屍", "尽": "盡", "层": "層", "屉": "屜", "届": "屆", "属": "屬", "屡": "屢", "岁": "歲",
    "岂": "豈", "岗": "崗", "岛": "島", "岭": "嶺", "峡": "峽", "巅": "巔", "币": "幣", "帅": "帥",
    "师": "師", "帐": "帳", "帘": "簾", "帜": "幟", "带": "帶", "帮": "幫", "干": "乾", "并": "並",
    "广": "廣", "庄": "莊", "庆": "慶", "庐": "廬", "库": "庫", "应": "應", "庙": "廟", "庞": "龐",
    "废": "廢", "开": "開", "异": "異", "弃": "棄", "张": "張", "弥": "彌", "弦": "弦", "弯": "彎",
    "弹": "彈", "强": "強", "归": "歸", "当": "當", "录": "錄", "彻": "徹", "径": "徑", "忆": "憶",
    "忧": "憂", "快": "快", "怀": "懷", "态": "態", "总": "總", "恳": "懇", "恶": "惡", "恼": "惱",
    "悬": "懸", "惊": "驚", "惨": "慘", "惯": "慣", "愤": "憤", "愿": "願", "慑": "懾", "懒": "懶",
    "戏": "戲", "战": "戰", "户": "戶", "扑": "撲", "执": "執", "扩": "擴", "扫": "掃", "扬": "揚",
    "扰": "擾", "抚": "撫", "护": "護", "报": "報", "担": "擔", "拟": "擬", "拥": "擁", "拦": "攔",
    "拧": "擰", "拨": "撥", "择": "擇", "挂": "掛", "挚": "摯", "挛": "攣", "挤": "擠", "挥": "揮",
    "损": "損", "换": "換", "据": "據", "掷": "擲", "摄": "攝", "摆": "擺", "摇": "搖", "摊": "攤",
    "撑": "撐", "撤": "撤", "撕": "撕", "播": "播", "扑": "撲", "敌": "敵", "敛": "斂", "数": "數",
    "斋": "齋", "断": "斷", "无": "無", "旧": "舊", "时": "時", "旷": "曠", "昼": "晝", "显": "顯",
    "晋": "晉", "晒": "曬", "晓": "曉", "晕": "暈", "暂": "暫", "术": "術", "机": "機", "杀": "殺",
    "杂": "雜", "权": "權", "条": "條", "来": "來", "杨": "楊", "极": "極", "构": "構", "枢": "樞",
    "枣": "棗", "枪": "槍", "枫": "楓", "柜": "櫃", "标": "標", "栈": "棧", "栋": "棟", "栏": "欄",
    "树": "樹", "样": "樣", "核": "核", "档": "檔", "桥": "橋", "检": "檢", "椭": "橢", "楼": "樓",
    "概": "概", "横": "橫", "欢": "歡", "欧": "歐", "残": "殘", "殴": "毆", "毁": "毀", "毕": "畢",
    "气": "氣", "氢": "氫", "氧": "氧", "汇": "匯", "汉": "漢", "汤": "湯", "沟": "溝", "没": "沒",
    "沧": "滄", "沪": "滬", "沥": "瀝", "沦": "淪", "浅": "淺", "测": "測", "济": "濟", "浑": "渾",
    "浓": "濃", "涂": "塗", "涌": "湧", "润": "潤", "涨": "漲", "涩": "澀", "淀": "澱", "渗": "滲",
    "温": "溫", "湿": "濕", "湾": "灣", "溃": "潰", "溅": "濺", "滤": "濾", "滥": "濫", "滨": "濱",
    "滩": "灘", "灭": "滅", "灯": "燈", "灵": "靈", "灾": "災", "灿": "燦", "炉": "爐", "点": "點",
    "炼": "煉", "烂": "爛", "烃": "烴", "烧": "燒", "热": "熱", "焦": "焦", "爱": "愛", "爷": "爺",
    "牵": "牽", "牺": "犧", "状": "狀", "犹": "猶", "独": "獨", "狭": "狹", "狮": "獅", "狱": "獄",
    "猎": "獵", "猪": "豬", "献": "獻", "玛": "瑪", "环": "環", "现": "現", "玺": "璽", "琐": "瑣",
    "瑶": "瑤", "瓮": "甕", "电": "電", "画": "畫", "畅": "暢", "疗": "療", "疟": "瘧", "疡": "瘍",
    "疮": "瘡", "疯": "瘋", "痒": "癢", "瘫": "癱", "癫": "癲", "皑": "皚", "皱": "皺", "盏": "盞",
    "盐": "鹽", "监": "監", "盖": "蓋", "盗": "盜", "盘": "盤", "着": "著", "睁": "睜", "瞒": "瞞",
    "瞩": "矚", "矫": "矯", "矿": "礦", "码": "碼", "砖": "磚", "砚": "硯", "硕": "碩", "确": "確",
    "碱": "鹼", "碍": "礙", "礼": "禮", "社": "社", "祯": "禎", "祸": "禍", "离": "離", "种": "種",
    "积": "積", "称": "稱", "秽": "穢", "税": "稅", "稳": "穩", "穷": "窮", "窃": "竊", "窍": "竅",
    "窑": "窯", "窜": "竄", "窝": "窩", "竞": "競", "笔": "筆", "笋": "筍", "筑": "築", "筛": "篩",
    "筹": "籌", "签": "簽", "简": "簡", "篮": "籃", "类": "類", "粮": "糧", "粪": "糞", "糟": "糟",
    "紧": "緊", "红": "紅", "纤": "纖", "约": "約", "级": "級", "纪": "紀", "纯": "純", "纲": "綱",
    "纳": "納", "纵": "縱", "纷": "紛", "纸": "紙", "纹": "紋", "纺": "紡", "线": "線", "练": "練",
    "组": "組", "细": "細", "织": "織", "终": "終", "绊": "絆", "经": "經", "绑": "綁", "结": "結",
    "绕": "繞", "绘": "繪", "给": "給", "络": "絡", "绝": "絕", "统": "統", "继": "繼", "绩": "績",
    "绪": "緒", "续": "續", "维": "維", "绵": "綿", "综": "綜", "绿": "綠", "缓": "緩", "编": "編",
    "缘": "緣", "缠": "纏", "缩": "縮", "缴": "繳", "网": "網", "罗": "羅", "罚": "罰", "罢": "罷",
    "义": "義", "习": "習", "翘": "翹", "耸": "聳", "耻": "恥", "联": "聯", "聪": "聰", "肃": "肅",
    "肠": "腸", "肤": "膚", "肿": "腫", "胀": "脹", "胁": "脅", "胆": "膽", "胜": "勝", "胧": "朧",
    "脉": "脈", "脏": "臟", "脐": "臍", "脑": "腦", "脓": "膿", "脚": "腳", "脱": "脫", "脸": "臉",
    "腊": "臘", "腻": "膩", "腾": "騰", "舆": "輿", "舰": "艦", "舱": "艙", "艰": "艱", "艳": "艷",
    "艺": "藝", "节": "節", "范": "範", "茎": "莖", "茧": "繭", "荆": "荊", "草": "草", "荐": "薦",
    "荡": "蕩", "荣": "榮", "药": "藥", "获": "獲", "莹": "瑩", "营": "營", "萧": "蕭", "萨": "薩",
    "落": "落", "著": "著", "葱": "蔥", "蒋": "蔣", "蓝": "藍", "藏": "藏", "蕴": "蘊", "虑": "慮",
    "虫": "蟲", "虽": "雖", "虾": "蝦", "蚁": "蟻", "蚕": "蠶", "蛮": "蠻", "融": "融", "补": "補",
    "表": "表", "衬": "襯", "衰": "衰", "装": "裝", "裤": "褲", "覆": "覆", "见": "見", "观": "觀",
    "规": "規", "视": "視", "览": "覽", "觉": "覺", "誉": "譽", "计": "計", "订": "訂", "认": "認",
    "讨": "討", "让": "讓", "训": "訓", "议": "議", "讯": "訊", "记": "記", "讲": "講", "讳": "諱",
    "许": "許", "论": "論", "设": "設", "访": "訪", "证": "證", "评": "評", "识": "識", "诉": "訴",
    "诊": "診", "词": "詞", "译": "譯", "试": "試", "诗": "詩", "诚": "誠", "话": "話", "诞": "誕",
    "询": "詢", "该": "該", "详": "詳", "语": "語", "误": "誤", "诱": "誘", "说": "說", "请": "請",
    "诸": "諸", "诺": "諾", "读": "讀", "课": "課", "谁": "誰", "调": "調", "谅": "諒", "谈": "談",
    "谊": "誼", "谋": "謀", "谓": "謂", "谜": "謎", "谢": "謝", "谨": "謹", "谱": "譜", "贝": "貝",
    "贞": "貞", "负": "負", "贡": "貢", "财": "財", "责": "責", "贤": "賢", "败": "敗", "账": "帳",
    "货": "貨", "质": "質", "贩": "販", "贪": "貪", "贫": "貧", "购": "購", "贮": "貯", "贯": "貫",
    "贱": "賤", "贴": "貼", "贵": "貴", "贷": "貸", "贸": "貿", "费": "費", "贺": "賀", "贼": "賊",
    "资": "資", "赋": "賦", "赌": "賭", "赎": "贖", "赏": "賞", "赐": "賜", "赔": "賠", "赖": "賴",
    "赚": "賺", "赛": "賽", "赞": "贊", "赠": "贈", "赢": "贏", "趋": "趨", "跃": "躍", "践": "踐",
    "踪": "蹤", "躯": "軀", "车": "車", "轧": "軋", "轨": "軌", "转": "轉", "轮": "輪", "软": "軟",
    "轻": "輕", "载": "載", "较": "較", "辅": "輔", "辆": "輛", "辈": "輩", "辉": "輝", "辑": "輯",
    "输": "輸", "辖": "轄", "辞": "辭", "辩": "辯", "边": "邊", "辽": "遼", "达": "達", "迁": "遷",
    "过": "過", "迈": "邁", "运": "運", "还": "還", "这": "這", "进": "進", "远": "遠", "违": "違",
    "连": "連", "迟": "遲", "迹": "跡", "适": "適", "选": "選", "逊": "遜", "递": "遞", "逻": "邏",
    "遗": "遺", "遥": "遙", "邓": "鄧", "邮": "郵", "邻": "鄰", "郁": "鬱", "郑": "鄭", "酿": "釀",
    "释": "釋", "里": "裡", "鉴": "鑑", "针": "針", "钉": "釘", "钙": "鈣", "钝": "鈍", "钠": "鈉",
    "钢": "鋼", "钦": "欽", "钩": "鉤", "钮": "鈕", "钱": "錢", "钻": "鑽", "钾": "鉀", "铁": "鐵",
    "铂": "鉑", "铃": "鈴", "铅": "鉛", "铆": "鉚", "铜": "銅", "铝": "鋁", "铭": "銘", "铬": "鉻",
    "银": "銀", "铸": "鑄", "铺": "鋪", "链": "鏈", "销": "銷", "锁": "鎖", "锂": "鋰", "锅": "鍋",
    "锌": "鋅", "锐": "銳", "错": "錯", "锡": "錫", "锦": "錦", "键": "鍵", "镁": "鎂", "镇": "鎮",
    "镜": "鏡", "长": "長", "门": "門", "闪": "閃", "闭": "閉", "问": "問", "闯": "闖", "闰": "閏",
    "闲": "閒", "间": "間", "闷": "悶", "闸": "閘", "闹": "鬧", "闻": "聞", "阀": "閥", "阁": "閣",
    "阅": "閱", "阐": "闡", "阔": "闊", "队": "隊", "阳": "陽", "阴": "陰", "阵": "陣", "阶": "階",
    "阻": "阻", "际": "際", "陆": "陸", "陈": "陳", "陕": "陝", "降": "降", "险": "險", "随": "隨",
    "隐": "隱", "隶": "隸", "难": "難", "雾": "霧", "震": "震", "霉": "黴", "静": "靜", "韦": "韋",
    "韧": "韌", "韩": "韓", "韵": "韻", "页": "頁", "顶": "頂", "顷": "頃", "项": "項", "顺": "順",
    "须": "須", "顽": "頑", "顾": "顧", "顿": "頓", "颁": "頒", "颂": "頌", "预": "預", "颅": "顱",
    "领": "領", "颇": "頗", "颈": "頸", "频": "頻", "颗": "顆", "题": "題", "颜": "顏", "额": "額",
    "颠": "顛", "颤": "顫", "风": "風", "飘": "飄", "飞": "飛", "饥": "飢", "饭": "飯", "饮": "飲",
    "饰": "飾", "饱": "飽", "饲": "飼", "饵": "餌", "饶": "饒", "馆": "館", "马": "馬", "驰": "馳",
    "驱": "驅", "驳": "駁", "驻": "駐", "驾": "駕", "骂": "罵", "骄": "驕", "骇": "駭", "验": "驗",
    "骑": "騎", "骗": "騙", "骚": "騷", "骤": "驟", "鱼": "魚", "鲁": "魯", "鲜": "鮮", "鸟": "鳥",
    "鸡": "雞", "鸣": "鳴", "鸭": "鴨", "麦": "麥", "麻": "麻", "黄": "黃", "齐": "齊", "齿": "齒",
    "龄": "齡", "龙": "龍", "龟": "龜",
  };
  // Remove ambiguous 1-to-many chars from single-char map so already-Traditional words (機制/控制/干擾/復發/頭髮) are NEVER corrupted!
  delete S2T_EXTRA["制"];
  delete S2T_EXTRA["干"];
  delete S2T_EXTRA["复"];
  delete S2T_EXTRA["发"];
  delete S2T_EXTRA["里"];
  delete S2T_EXTRA["系"];
  delete S2T_EXTRA["只"];
  Object.assign(S2T_MAP, S2T_EXTRA);

  function toTraditionalZh(str) {
    if (!str) return "";
    let pre = String(str);
    for (const [rx, rep] of S2T_PHRASES) pre = pre.replace(rx, rep);
    let out = "";
    for (let i = 0; i < pre.length; i++) {
      const ch = pre[i];
      out += S2T_MAP[ch] || ch;
    }
    // Taiwan clinical phrasing normalization (preserves 機制/控制/限制/抑制/干擾/乾燥/復發/頭髮/製劑/關係)
    return out
      .replace(/老年科的/g, "高齡者")
      .replace(/老年人的/g, "高齡者")
      .replace(/老年人/g, "高齡者")
      .replace(/1\.73\s*m?\s*[（(]\s*2\s*[）)]/gi, "1.73 m²")
      .replace(/m\s*[（(]\s*2\s*[）)]/gi, "m²")
      .replace(/血栓性血小板減少性紫癜/g, "血栓性血小板低下紫斑症")
      .replace(/溶血性尿毒症綜合徵/g, "溶血性尿毒症候群")
      .replace(/綜合徵/g, "症候群")
      .replace(/腎功能損害/g, "腎功能不全")
      .replace(/肝功能損害/g, "肝功能不全")
      .replace(/穀濃度/g, "谷底濃度")
      .replace(/肌酸酐清除率(?!\s*[（(]CrCl[）)])/g, "肌酸酐廓清率（CrCl）")
      .replace(/標籤外/g, "仿單標示外 (Off-label)")
      .replace(/根據根據/g, "根據");
  }

  // Common clinical drug names to ALWAYS keep in English (never mistranslate to 阿利沙巴 / 華法林 / etc.)
  const COMMON_DRUGS_EN = [
    "Apixaban", "Rivaroxaban", "Dabigatran", "Edoxaban", "Warfarin", "Heparin", "Enoxaparin", "Fondaparinux", "Argatroban", "Bivalirudin",
    "Aspirin", "Clopidogrel", "Prasugrel", "Ticagrelor", "Cangrelor", "Cilostazol",
    "Vancomycin", "Teicoplanin", "Linezolid", "Daptomycin", "Piperacillin-tazobactam", "Piperacillin", "Tazobactam",
    "Cefepime", "Ceftriaxone", "Cefazolin", "Ceftazidime", "Meropenem", "Imipenem", "Ertapenem", "Aztreonam",
    "Gentamicin", "Tobramycin", "Amikacin", "Levofloxacin", "Ciprofloxacin", "Moxifloxacin", "Azithromycin", "Clarithromycin",
    "Amphotericin B", "Fluconazole", "Voriconazole", "Posaconazole", "Isavuconazole", "Caspofungin", "Micafungin", "Anidulafungin",
    "Metformin", "Insulin", "Empagliflozin", "Dapagliflozin", "Canagliflozin", "Semaglutide", "Tirzepatide", "Liraglutide", "Sitagliptin", "Linagliptin", "Glimepiride", "Pioglitazone",
    "Spironolactone", "Eplerenone", "Finerenone", "Furosemide", "Torsemide", "Bumetanide", "Hydrochlorothiazide", "Chlorthalidone", "Metolazone",
    "Lisinopril", "Enalapril", "Ramipril", "Captopril", "Losartan", "Valsartan", "Candesartan", "Irbesartan", "Sacubitril",
    "Amlodipine", "Nifedipine", "Nicardipine", "Diltiazem", "Verapamil", "Metoprolol", "Carvedilol", "Bisoprolol", "Propranolol", "Esmolol", "Labetalol",
    "Amiodarone", "Digoxin", "Lidocaine", "Flecainide", "Propafenone", "Sotalol", "Dofetilide", "Adenosine", "Atropine",
    "Atorvastatin", "Rosuvastatin", "Simvastatin", "Pravastatin", "Ezetimibe", "Fenofibrate", "Evolocumab", "Alirocumab",
    "Acetaminophen", "Paracetamol", "Ibuprofen", "Naproxen", "Ketorolac", "Celecoxib", "Diclofenac", "Indomethacin", "Meloxicam",
    "Morphine", "Fentanyl", "Hydromorphone", "Oxycodone", "Tramadol", "Methadone", "Naloxone", "Propofol", "Midazolam", "Lorazepam", "Diazepam", "Dexmedetomidine", "Ketamine", "Etomidate", "Rocuronium", "Cisatracurium",
    "Phenytoin", "Fosphenytoin", "Levetiracetam", "Valproate", "Valproic acid", "Carbamazepine", "Lamotrigine", "Lacosamide", "Phenobarbital", "Topiramate", "Gabapentin", "Pregabalin",
    "Lithium", "Clozapine", "Olanzapine", "Quetiapine", "Risperidone", "Haloperidol", "Sertraline", "Fluoxetine", "Escitalopram", "Venlafaxine", "Duloxetine", "Bupropion",
    "Prednisone", "Prednisolone", "Methylprednisolone", "Hydrocortisone", "Dexamethasone", "Fludrocortisone",
    "Omeprazole", "Esomeprazole", "Pantoprazole", "Lansoprazole", "Rabeprazole", "Famotidine", "Sucralfate", "Octreotide", "Lactulose", "Rifaximin",
    "Methotrexate", "Tacrolimus", "Cyclosporine", "Mycophenolate", "Sirolimus", "Everolimus", "Azathioprine", "Cyclophosphamide", "Allopurinol", "Febuxostat", "Colchicine",
    "Norepinephrine", "Epinephrine", "Vasopressin", "Dopamine", "Dobutamine", "Milrinone", "Phenylephrine", "Nitroglycerin", "Nitroprusside",
    "Alpha-Lipoic Acid", "Beta-Blockers", "Beta-Blocker", "Articaine", "Acarbose", "Acamprosate", "Acitretin", "Acyclovir", "Valacyclovir",
    "CYP3A4", "CYP2D6", "CYP2C9", "CYP2C19", "CYP1A2", "P-gp", "ACE Inhibitors", "ARBs", "SSRIs", "SNRIs", "MAOIs", "PPIs", "NSAIDs",
  ];
  const COMMON_DRUGS_RX = new RegExp(`\\b(?:${COMMON_DRUGS_EN.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "gi");
  // Dynamic set of ALL 3,142 adult drug names from index.json so ZERO drug names (like Isoniazid) ever get translated to Chinese!
  let ALL_DRUG_WORDS = new Set(COMMON_DRUGS_EN.map((n) => n.toLowerCase()));
  function buildAllDrugWordSet(indexList) {
    ALL_DRUG_WORDS = new Set(COMMON_DRUGS_EN.map((n) => n.toLowerCase()));
    for (const d of indexList) {
      const nm = String(d.name || "").trim();
      if (nm.length >= 4 && /^[A-Za-z][A-Za-z0-9\-]+$/.test(nm)) {
        ALL_DRUG_WORDS.add(nm.toLowerCase());
      }
      // Also add individual ingredient words of combination drugs (>=6 chars, excluding generic English words!)
      for (const part of nm.split(/[\s,+/(]+/)) {
        const clean = part.replace(/[^A-Za-z\-]/g, "");
        if (clean.length >= 6 && !/^(?:tablet|capsule|sodium|chloride|sulfate|acetate|calcium|potassium|magnesium|solution|ointment|injection|hydrochloride|combination|combinations|vaccine|factor|protein|complex|liposome|other|without|blood|water|normal|system|major|minor|acute|chronic|alcohol|extract|powder|liquid|sterile|topical|systemic|ophthalmic|nasal|vaginal|rectal|extended|release|delayed|immediate|concentrate|suspension|emulsion|carbon|dioxide|oxygen|nitrogen|citric|lactic|acetic|boric|salicylic|ascorbic|folic|amino|acids|vitamin|minerals)$/i.test(clean)) {
          ALL_DRUG_WORDS.add(clean.toLowerCase());
        }
      }
    }
  }

  function trimCompleteSentence(text, maxLen) {
    const t = String(text || "").trim();
    if (t.length <= maxLen) return t;
    const sub = t.slice(0, maxLen);
    const matches = [...sub.matchAll(/[.。!?;；\n](?:\s|$)/g)];
    if (matches.length && matches[matches.length - 1].index > maxLen * 0.45) {
      return sub.slice(0, matches[matches.length - 1].index + 1).trim();
    }
    return sub.replace(/\s+\S*$/, "").trim() + "。";
  }

  // Protect clinical numbers, units, abbreviations, AND English drug names with Google-Translate-safe tokens (QZX00Q)
  function protectClinicalTokens(text, extraDrugNames = []) {
    const tokens = [];
    const addTok = (m) => {
      const idx = tokens.length;
      tokens.push(m);
      return ` QZX${String(idx).padStart(2, "0")}Q `;
    };
    let masked = String(text)
      .replace(/^\s*&\s*Lactation\s*/gi, "")
      .replace(/\bDrug-Drug\s+Major\b/gi, "【重大藥物交互作用 Drug-Drug Major】")
      .replace(/\bDrug-Drug\s+Moderate\b/gi, "【中度藥物交互作用 Drug-Drug Moderate】")
      .replace(/\bDrug-Drug\s+Minor\b/gi, "【輕度藥物交互作用 Drug-Drug Minor】")
      .replace(/\bDrug-Food\b/gi, "【藥物-食物交互作用 Drug-Food】")
      .replace(/\bDrug-Ethanol\b/gi, "【藥物-酒精交互作用 Drug-Ethanol】")
      .replace(/\bDrug-Lab\b/gi, "【藥物-檢驗干擾 Drug-Lab】")
      .replace(/\bm\s*\(\s*2\s*\)/gi, "m²")
      .replace(/(\b1\.73\s*|\b\/)m2\b/gi, "$1m²")
      .replace(/\s*\(\s*Ref(?:erences?)?(?:\s*[\d,\s–-]+)?\s*\)/gi, "")
      .replace(/(?<=[.。\)])\s+\d{1,3}(?:\s*,\s*\d{1,3})*(?=\s*(?:\n|$))/g, "");

    // 1. Protect extra drug names
    const cleanExtras = extraDrugNames.filter((n) => n && n.length >= 4);
    if (cleanExtras.length) {
      const rxExtra = new RegExp(`\\b(?:${cleanExtras.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "gi");
      masked = masked.replace(rxExtra, (m) => addTok(m));
    }
    // 2. Protect ALL 3,142 adult drug names from our formulary (e.g. Isoniazid, Rifampin, Articaine, etc.)
    masked = masked.replace(COMMON_DRUGS_RX, (m) => addTok(m));
    masked = masked.replace(/\b[A-Za-z][A-Za-z\-]{4,}\b/g, (word) => {
      if (ALL_DRUG_WORDS.has(word.toLowerCase())) return addTok(word);
      return word;
    });
    // 3. Protect dosing numbers, units, and clinical abbreviations
    masked = masked.replace(
      /(\b\d+(?:\.\d+)?(?:\s*(?:to|–|-)\s*\d+(?:\.\d+)?)?\s*(?:mg\/kg(?:\/(?:day|dose|hr|hour|min))?|mcg\/kg(?:\/(?:min|hr|hour|dose))?|mL\/kg(?:\/(?:hr|hour))?|units?\/kg|mEq\/kg|mg(?:\/(?:day|dose|mL|min|m²|m2))?|mcg(?:\/(?:day|dose|min|hr))?|g(?:\/(?:day|dose))?|mL\/min(?:\/1\.73\s*m²)?|mEq\/L|mmol\/L|ng\*hr\/mL|ng·hr\/mL|IU|%|units?)\b|\b1\.73\s*m²\b|\b(?:CrCl|eGFR|GFR|SCr|Child-Pugh|AUC\/MIC|AUC0-\d+|AUC|HbA1c|PTH|HD|PD|CAPD|CRRT|PIRRT|IV|IM|PO|SubQ|SUBQ|Q\d+(?:–|-)\d+H|Q\d+H|BID|TID|QID|PRN|INR|aPTT|PT|CBC|ANC|anti-Xa|QTc|NSAIDs?|DOACs?|ACEi|ARB)\b)/g,
      (m) => addTok(m)
    );
    return { masked, tokens };
  }

  function restoreClinicalTokens(text, tokens) {
    let out = String(text || "").replace(/\s*QZX\s*(\d{2,3})\s*Q\s*/gi, (_, idx) => {
      const val = tokens[Number(idx)];
      return val !== undefined ? ` ${val} ` : "";
    });
    // Strip any leftover Chinese "(參考文獻)" or citation lists
    out = out.replace(/\s*[（(]\s*參考文獻[^）)]*[）)]/g, "");
    out = out.replace(/(?<=[.。\)）])\s+\d{1,3}(?:\s*,\s*\d{1,3})*(?=\s*(?:\n|$))/g, "");
    out = out.replace(/毒品-毒品專業/g, "【重大藥物交互作用 Drug-Drug Major】");
    out = out.replace(/毒品-毒品中度/g, "【中度藥物交互作用 Drug-Drug Moderate】");
    out = out.replace(/\bm\s*\(\s*2\s*\)/gi, "m²");
    out = out.replace(/\s{2,}/g, " ").replace(/\s+([，。；：、）)])/g, "$1").trim();
    return toTraditionalZh(out);
  }

  // Local-only offline clinical glossary (ZERO external API calls!)
  async function translateBatchToZh() {
    return false;
  }

  function resolveZhText(raw, prebuiltZh = "") {
    if (prebuiltZh && typeof prebuiltZh === "string") {
      const cleaned = toTraditionalZh(prebuiltZh).trim();
      if (cleaned && cleaned !== String(raw || "").trim() && /[\u4e00-\u9fff]/.test(cleaned)) {
        return cleaned;
      }
    }
    const cached = getCachedZh(raw);
    if (cached) {
      const cleaned = toTraditionalZh(cached).trim();
      if (cleaned && cleaned !== String(raw || "").trim() && /[\u4e00-\u9fff]/.test(cleaned)) {
        return cleaned;
      }
    }
    return "";
  }

  function getLocalizedRaw(raw, lang = displayLang, prebuiltZh = "") {
    if (!raw) return "";
    if (lang === "en") return raw;
    return resolveZhText(raw, prebuiltZh) || toTraditionalZh(quickZhFallback(raw));
  }

  // Clinical Syntax Highlighter (Pediatric Hub Style — rich bold/color/chips so text is scannable!)
  function highlightClinicalText(raw) {
    if (!raw) return "";
    let h = escapeHtml(String(raw).replace(/\bm\s*\(\s*2\s*\)/gi, "m²").replace(/\s*[（(]\s*參考文獻[^）)]*[）)]/g, ""));

    // Bold lead-in topic phrases before colon
    h = h.replace(/(^|\n)([^。；\n<>]{2,32}[：:])(\s*)/g, '$1<span class="lead-term">$2</span>$3');

    // Critical safety / red flags (Red bold pill — negation-safe so "not contraindicated" / "並非禁用" is NEVER colored red!)
    h = h.replace(
      /(?<!\bnot\s+)(?<!\bno\s+)(?<!並非)(?<!非)(?<!不是)(絕對禁忌|禁用於|禁用|切勿超過|切勿使用|切勿|黑框警[語訊]|危及生命|致命|避免使用|謹慎使用|過早停用|立即停藥|休克|出血風險|血栓事件|嚴重腎功能不全|嚴重肝功能不全|腎毒性|肝毒性|耳毒性|過敏性休克|乳酸中毒|橫紋肌溶解|血清素症候群|\b(?:contraindicated|black box|boxed warning|life-threatening|fatal|anaphylaxis|extravasation|necrosis|torsades de pointes|QT prolongation|serotonin syndrome|lactic acidosis|rhabdomyolysis|hepatotoxicity|nephrotoxicity|avoid use|do not use|not interchangeable|bleeding risk|thrombotic events?)\b)/gi,
      '<span class="hl-danger">$1</span>'
    );
    // Strong recommendations / first-line / goals (Green bold pill — negation-safe so "not preferred" / "not FDA-approved" / "非首選" is NEVER colored green!)
    h = h.replace(
      /(?<!\bnot\s+)(?<!\bno\s+)(?<!\bnon-)(?<!非)(?<!並非)(?<!不為)(?<!不是)(首選|第一線|強烈建議|黃金標準|治療目標|最佳劑量|血糖控制|達標|實證建議|\b(?:Strong recommendation|first-line|drug of choice|preferred|gold standard|FDA[- ]approved)\b)/gi,
      '<span class="hl-strong">$1</span>'
    );
    // Dosing numbers, lab cutoffs, units, frequencies (Blue bold chip)
    h = h.replace(
      /([<>≤≥]\s*\d+(?:\.\d+)?\s*(?:mL\/min(?:\/1\.73\s*m²)?|mg\/dL|mEq\/L|mmol\/L|g\/dL|mcg\/mL|%|歲|小時|天)|\b\d+(?:\.\d+)?(?:\s*(?:to|–|-)\s*\d+(?:\.\d+)?)?\s*(?:mg\/kg(?:\/(?:day|dose|hr|hour|min))?|mcg\/kg(?:\/(?:min|hr|hour|dose))?|mL\/kg(?:\/(?:hr|hour))?|units?\/kg|mEq\/kg|mg(?:\/(?:day|dose|mL|min|m²))?|mcg(?:\/(?:day|dose|min|hr))?|g(?:\/(?:day|dose))?|grams?|mL\/min(?:\/1\.73\s*m²)?|mEq\/L|mmol\/L|ng\*hr\/mL|IU|%|units?|倍)\b|\b1\.73\s*m²\b|\b\d+(?:–|-)\d+\s*(?:小時|分鐘|天|週|歲)|\b每(?:日|天|週)\s*(?:一|二|兩|三|四|\d+)\s*次|\b每\s*\d+(?:–|-)?\d*\s*(?:小時|天|週))/gi,
      '<span class="dose-chip">$1</span>'
    );
    h = h.replace(
      /(\b(?:Q\d+(?:–|-)\d+H|Q\d+H|BID|TID|QID|QD|PRN|MAX(?:IMUM)?\s*(?:daily|single)?\s*(?:dose)?:?\s*\d+(?:,\d+)?(?:\.\d+)?\s*(?:mg|mcg|g|mL|units?)?(?:\/(?:day|dose))?)\b)/gi,
      '<span class="dose-chip">$1</span>'
    );
    // Routes (Teal chip)
    h = h.replace(
      /\b(IV|IM|PO|SubQ|SUBQ|Intravenous|Intramuscular|Subcutaneous|Oral|Topical|Ophthalmic|Inhalation|Intranasal)\b/g,
      '<span class="route-chip">$1</span>'
    );
    // Key diagnostic markers, symptoms, and organ conditions (Indigo highlight)
    h = h.replace(
      /(高血鈣|高鈣血症|低血鈣|高血鉀|低血鉀|低血鈉|骨密度低|骨質疏鬆症?|骨折|腎結石|副甲狀腺素|原發性副甲狀腺功能亢進症?|多尿|多飲|便秘|厭食|嘔吐|心房顫動|心房撲動|末期腎病|間歇性血液透析|血液透析|腹膜透析|肝硬化|貧血|血小板低下|肝功能檢查|血清肌酸酐|\b(?:CrCl|eGFR|GFR|SCr|Child-Pugh|INR|aPTT|PT|anti-Xa|AUC\/MIC|AUC0-\d+|AUC|HbA1c|PTH|QTc|ALT|AST|CBC|ANC|HD|CRRT|CAPD|PIRRT|PD)\b)/g,
      '<span class="hl-diag">$1</span>'
    );
    return h;
  }

  function splitClinicalPoints(rawText) {
    let text = String(rawText || "");
    text = text
      .replace(/\s*[●⚬◦•▪▸]\s*/g, "\n")
      .replace(/(?<=[^\n])(?=(?:成人腎功能不全|成人透析|肝功能不全|血液透析|混合血液透析|高齡者|高齡成人|透析|腎功能不全|連續性腎臟替代|延長型?間歇性|腹膜透析)\s*[（(:：])/g, "\n")
      .replace(/^[。；;.,:\s]+/, "");
    return text
      .split(/\n+/)
      // ONLY strip explicit bullet prefixes (bullet glyphs or "- " followed by space); NEVER strip numeric negative signs like "-140 degrees C" or "−0.9"!
      .map((s) => s.replace(/^(?:[●⚬◦•▪▸]|-\s+(?!\d)|[。；;]\s*)/, "").replace(/[;；]\s*$/, "。").trim())
      .filter((s) => s.length >= 1 && /[A-Za-z0-9\u4e00-\u9fff]/.test(s));
  }

  function hasDistinctZhTranslation(raw, prebuiltZh = "") {
    if (!raw) return false;
    return !!resolveZhText(raw, prebuiltZh);
  }

  function renderRichBulletCards(rawText, lang = displayLang, prebuiltZh = "") {
    if (lang === "bi") {
      const enItems = splitClinicalPoints(rawText);
      const enHtml = enItems.length
        ? `<ul class="bullet-list">${enItems.map((it) => `<li>${highlightClinicalText(it)}</li>`).join("")}</ul>`
        : highlightClinicalText(rawText);
      const zhResolved = resolveZhText(rawText, prebuiltZh);
      if (!zhResolved) {
        return `
          <div class="bilingual-col">
            <div class="bilingual-col-lbl">🇺🇸 English 實證原文（本機離線模式：此段落暫無本機譯文，不外傳機翻）</div>
            ${enHtml}
          </div>
        `;
      }
      const zhItems = splitClinicalPoints(zhResolved);
      const zhHtml = zhItems.length
        ? `<ul class="bullet-list">${zhItems.map((it) => `<li>${highlightClinicalText(it)}</li>`).join("")}</ul>`
        : highlightClinicalText(zhResolved);
      return `
        <div class="bilingual-grid">
          <div class="bilingual-col">
            <div class="bilingual-col-lbl">🇹🇼 繁體中文對照</div>
            ${zhHtml}
          </div>
          <div class="bilingual-col">
            <div class="bilingual-col-lbl">🇺🇸 English 原文</div>
            ${enHtml}
          </div>
        </div>
      `;
    }
    const text = lang === "en" ? String(rawText || "") : getLocalizedRaw(rawText, "zh", prebuiltZh);
    const items = splitClinicalPoints(text);
    if (!items.length) return `<div class="source-text">${renderLocalizedBlock(rawText, lang, prebuiltZh)}</div>`;
    return `<ul class="bullet-list">${items.map((it) => `<li>${highlightClinicalText(it)}</li>`).join("")}</ul>`;
  }

  function renderLocalizedBlock(raw, lang = displayLang, prebuiltZh = "") {
    if (!raw) return "";
    if (lang === "en") return highlightClinicalText(raw);
    if (lang === "zh") return highlightClinicalText(getLocalizedRaw(raw, "zh", prebuiltZh));
    const zhResolved = resolveZhText(raw, prebuiltZh);
    if (!zhResolved) {
      return `
        <div class="bilingual-col">
          <div class="bilingual-col-lbl">🇺🇸 English 實證原文（此段落暫無本機譯文，不外傳機翻）</div>
          <div>${highlightClinicalText(raw)}</div>
        </div>
      `;
    }
    return `
      <div class="bilingual-grid">
        <div class="bilingual-col">
          <div class="bilingual-col-lbl">🇹🇼 繁體中文對照</div>
          <div>${highlightClinicalText(zhResolved)}</div>
        </div>
        <div class="bilingual-col">
          <div class="bilingual-col-lbl">🇺🇸 English 原文</div>
          <div>${highlightClinicalText(raw)}</div>
        </div>
      </div>
    `;
  }

  function sourceBadgeHtml(src) {
    if (src === "UpToDate") return '<span class="badge badge-info">UpToDate</span>';
    if (src === "DynaMed") return '<span class="badge badge-ok">DynaMed</span>';
    if (src === "Micromedex") return '<span class="badge badge-violet">Micromedex</span>';
    return `<span class="badge badge-cat">${escapeHtml(src)}</span>`;
  }

  // --- Pure XML 4-5 Step Inline SVG Decision Flow (ZERO HTML tags inside <svg>!) ---
  function buildFiveStepSvg(steps) {
    const cleanSteps = (steps || []).slice(0, 5);
    if (!cleanSteps.length) return "";
    const n = cleanSteps.length;
    const boxW = 148;
    const gap = 22;
    const totalW = n * boxW + (n - 1) * gap + 20;
    const palette = ["#2563eb", "#0891b2", "#059669", "#d97706", "#7c3aed"];
    const clip = (s, max) => {
      const t = String(s || "").replace(/\s+/g, " ").trim();
      return t.length > max ? t.slice(0, max - 1) + "…" : t;
    };
    const nodes = cleanSteps.map((st, i) => {
      const x = 10 + i * (boxW + gap);
      const col = palette[i % palette.length];
      const arrow = i < n - 1
        ? `<line x1="${x + boxW}" y1="36" x2="${x + boxW + gap - 4}" y2="36" stroke="#94a3b8" stroke-width="2" /><polygon points="${x + boxW + gap - 4},31 ${x + boxW + gap},36 ${x + boxW + gap - 4},41" fill="#94a3b8" />`
        : "";
      return `<g><rect x="${x}" y="8" width="${boxW}" height="56" rx="10" fill="var(--surface)" stroke="${col}" stroke-width="1.8" /><text x="${x + 10}" y="27" font-size="11" font-weight="700" fill="${col}">${escapeHtml(clip(st.title, 14))}</text><text x="${x + 10}" y="47" font-size="10.5" fill="var(--text-muted)">${escapeHtml(clip(st.sub, 16))}</text></g>${arrow}`;
    }).join("");
    return `<div class="svg-flow-wrap"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} 72" width="100%" style="min-width:${Math.min(totalW, 560)}px;max-height:76px;display:block;" role="img" aria-label="臨床決策步驟流程圖">${nodes}</svg></div>`;
  }

  // --- Float Plain-Language Explainer (52-Module Unified UX) ---
  function openFloatExplain(title, items) {
    const bd = $("cpa-float-backdrop");
    const ttl = $("cpaFloatTitle");
    const bdg = $("cpaFloatBadge");
    const body = $("cpaFloatBody");
    if (!bd || !body) return;
    const valid = (items || []).filter((x) => x && (x.en || x.zh));
    const zhCount = valid.filter((x) => x.zh && /[\u4e00-\u9fff]/.test(x.zh) && x.zh.trim() !== String(x.en || "").trim()).length;
    const statusLbl = !valid.length
      ? "離線術語輔助＋原文對照"
      : zhCount === valid.length
        ? "完整靜態繁中（本機離線）"
        : zhCount > 0
          ? `部分靜態繁中 (partialZh: ${zhCount}/${valid.length}) ＋ 英文原文對照`
          : "離線術語輔助＋原文對照";
    ttl.textContent = `🔍 ${title}`;
    bdg.textContent = statusLbl;
    body.innerHTML = valid.slice(0, 12).map((it) => `
      <div style="padding:10px 12px;margin-bottom:8px;border-radius:10px;background:var(--surface-alt);border:1px solid var(--border);">
        ${it.lbl ? `<div style="font-size:11.5px;font-weight:800;color:var(--primary-dark);margin-bottom:4px;">${escapeHtml(it.lbl)}</div>` : ""}
        ${it.zh ? `<div style="margin-bottom:4px;">${highlightClinicalText(toTraditionalZh(it.zh))}</div>` : ""}
        ${it.en ? `<div style="font-size:12px;color:var(--text-muted);">${highlightClinicalText(it.en)}</div>` : ""}
      </div>
    `).join("") || '<div style="color:var(--text-muted);">暫無可展開之逐句詳解內容。</div>';
    bd.classList.add("open");
    $("btnCpaFloatClose")?.focus();
  }

  function closeFloatExplain() {
    $("cpa-float-backdrop")?.classList.remove("open");
  }

  // --- Theme (Synced with 52-Module Main Site via cpa2_theme) ---
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("cpa2_theme", theme);
      localStorage.setItem("cpa_formulary_theme", theme);
    } catch (_) {}
    if ($("btnTheme")) $("btnTheme").textContent = theme === "dark" ? "☀️" : "🌓";
  }
  function initTheme() {
    let saved = "light";
    try { saved = localStorage.getItem("cpa2_theme") || localStorage.getItem("cpa_formulary_theme") || "light"; } catch (_) {}
    applyTheme(saved);
    $("btnTheme").addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    });
  }

  // --- Adult Renal / Body Size Calculations (V2-C: never silently raise 25 kg -> 30 kg!) ---
  function calcAdultMetrics() {
    const rawAge = Number(pt.age);
    const rawW = Number(pt.weight);
    const rawH = Number(pt.height);
    const rawScr = Number(pt.scr);
    const age = Number.isFinite(rawAge) && rawAge >= 18 ? rawAge : 65;
    const w = Number.isFinite(rawW) && rawW > 0 ? rawW : 70;
    const h = Number.isFinite(rawH) && rawH > 0 ? rawH : 170;
    const scr = Number.isFinite(rawScr) && rawScr > 0 ? rawScr : 1.0;
    const isF = pt.sex === "F";

    const heightIn = h / 2.54;
    const ibw = Math.max(35, (isF ? 45.5 : 50) + 2.3 * Math.max(0, heightIn - 60));
    const adjbw = ibw + 0.4 * (w - ibw);
    const bmi = w / ((h / 100) * (h / 100));
    const bsa = Math.sqrt((h * w) / 3600);

    let cgWeight = w;
    let cgWeightLbl = "ABW";
    if (w > ibw * 1.2) {
      cgWeight = adjbw;
      cgWeightLbl = "AdjBW";
    } else if (w >= ibw) {
      cgWeight = ibw;
      cgWeightLbl = "IBW";
    }
    const crcl = ((140 - age) * cgWeight) / (72 * scr) * (isF ? 0.85 : 1.0);

    const kappa = isF ? 0.7 : 0.9;
    const alpha = isF ? -0.241 : -0.302;
    const ratio = scr / kappa;
    const egfr =
      142 *
      Math.pow(Math.min(ratio, 1), alpha) *
      Math.pow(Math.max(ratio, 1), -1.2) *
      Math.pow(0.9938, age) *
      (isF ? 1.012 : 1.0);

    return { age, w, h, scr, isF, ibw, adjbw, bmi, bsa, crcl, egfr, cgWeightLbl, liver: pt.liver, dialysis: pt.dialysis, preg: pt.preg };
  }

  // --- P0-04: Structured Renal / Hepatic / Dialysis Matcher ---
  // * Strictly compares CrCl against m.crcl (mL/min, unrounded) and eGFR/GFR against m.egfr (mL/min/1.73 m², unrounded)
  // * Parses conditions ONLY from row.cond (never guessing first number in row.action)
  // * Strict < vs <= boundary checks; strict HD vs PD vs CRRT vs PIRRT; strict Child-Pugh A/B/C
  // * Returns { matched: boolean, needsManual: boolean, reasons: string[] }
  function matchAdjRowToPatient(row, m) {
    const cond = String(row.cond || "");
    const lowCond = cond.toLowerCase();
    const reasons = [];
    let needsManual = false;

    // 1. Dialysis strict type matching (HD MUST NOT match peritoneal dialysis!)
    if (m.dialysis && m.dialysis !== "none") {
      const isPdCond = /\b(?:peritoneal|capd|apd|pd\b)\b/i.test(lowCond);
      const isCrrtCond = /\b(?:crrt|continuous renal replacement|cvvh|cvvhd|cvvhdf)\b/i.test(lowCond);
      const isPirrtCond = /\b(?:pirrt|sled|prolonged intermittent)\b/i.test(lowCond);
      const isHdCond = /\b(?:hemodialysis|intermittent hemodialysis|hybrid hemodialysis|\bhd\b)\b/i.test(lowCond);
      if (m.dialysis === "HD" && isHdCond && !isPdCond) reasons.push("血液透析 (HD)");
      else if (m.dialysis === "PD" && isPdCond) reasons.push("腹膜透析 (PD)");
      else if (m.dialysis === "CRRT" && isCrrtCond) reasons.push("CRRT 連續透析");
      else if (/\bdialysis\b/i.test(lowCond) && !isPdCond && !isCrrtCond && !isPirrtCond && !isHdCond) {
        needsManual = true;
      }
      return { matched: reasons.length > 0, needsManual, reasons };
    }

    // 2. Renal CrCl vs eGFR/GFR strict metric & operator matching (ONLY from row.cond!)
    if (row.cat === "renal") {
      const isEgfrCond = /\b(?:egfr|gfr)\b/i.test(cond) || /1\.73\s*m²/i.test(cond);
      const isCrclCond = /\b(?:crcl|creatinine clearance)\b/i.test(cond);
      const val = isEgfrCond ? m.egfr : isCrclCond ? m.crcl : null;
      const metricLbl = isEgfrCond ? "eGFR" : "CrCl";
      const unitLbl = isEgfrCond ? "mL/min/1.73 m²" : "mL/min";

      if (val !== null && Number.isFinite(val)) {
        // Range: "30 to 59", "15-29", "30–50"
        const rM = cond.match(/(\d+(?:\.\d+)?)\s*(?:to|–|-)\s*(\d+(?:\.\d+)?)/i);
        if (rM) {
          const lo = Number(rM[1]), hi = Number(rM[2]);
          if (val >= lo && val <= hi) reasons.push(`${metricLbl} ${fmt(val, 1)} 落於 ${lo}–${hi} ${unitLbl}`);
        } else {
          // Strict <= vs <
          const lteM = cond.match(/(?:<=|≤|or less|less than or equal to)\s*(\d+(?:\.\d+)?)/i) || cond.match(/(\d+(?:\.\d+)?)\s*(?:mL\/min[^\n]{0,12})?\s*or less/i);
          const ltM = !lteM && (cond.match(/(?:<|less than|below)\s*(\d+(?:\.\d+)?)/i));
          const gteM = cond.match(/(?:>=|≥|or greater|greater than or equal to)\s*(\d+(?:\.\d+)?)/i) || cond.match(/(\d+(?:\.\d+)?)\s*(?:mL\/min[^\n]{0,12})?\s*or greater/i);
          const gtM = !gteM && (cond.match(/(?:>|greater than|above)\s*(\d+(?:\.\d+)?)/i));

          if (lteM) {
            const th = Number(lteM[1]);
            if (val <= th) reasons.push(`${metricLbl} ${fmt(val, 1)} ≤ ${th} ${unitLbl}`);
          } else if (ltM) {
            const th = Number(ltM[1]);
            if (val < th) reasons.push(`${metricLbl} ${fmt(val, 1)} < ${th} ${unitLbl}`);
          } else if (gteM) {
            const th = Number(gteM[1]);
            if (val >= th) reasons.push(`${metricLbl} ${fmt(val, 1)} ≥ ${th} ${unitLbl}`);
          } else if (gtM) {
            const th = Number(gtM[1]);
            if (val > th) reasons.push(`${metricLbl} ${fmt(val, 1)} > ${th} ${unitLbl}`);
          } else {
            needsManual = true;
          }
        }
      } else if ((m.crcl !== null && m.crcl < 60) || (m.egfr !== null && m.egfr < 60)) {
        if (!/\b(?:dialysis|hemodialysis|peritoneal|crrt|pirrt)\b/i.test(lowCond)) {
          needsManual = true;
        }
      }
    }

    // 3. Hepatic strict Child-Pugh A/B/C matching (NEVER fallback generic hepatic to green match!)
    if (row.cat === "hepatic" && m.liver && m.liver !== "normal") {
      if (new RegExp(`child[- ]?pugh[^.\\n]{0,18}\\b${m.liver}\\b`, "i").test(cond)) {
        reasons.push(`Child-Pugh ${m.liver}`);
      } else if (/mild/i.test(lowCond) && m.liver === "A") {
        reasons.push("輕度肝損 (Child-Pugh A)");
      } else if (/moderate/i.test(lowCond) && m.liver === "B") {
        reasons.push("中度肝損 (Child-Pugh B)");
      } else if (/severe/i.test(lowCond) && m.liver === "C") {
        reasons.push("重度肝損 (Child-Pugh C)");
      } else if (/hepatic|cirrhosis|liver/i.test(lowCond)) {
        needsManual = true;
      }
    }

    // 4. Geriatric / Obesity strict match
    if (m.age !== null && m.age >= 65 && /older adult|geriatric|elderly|age\s*≥?\s*65/i.test(lowCond)) {
      reasons.push(`高齡 ${m.age} 歲`);
    }
    if (m.bmi !== null && m.bmi >= 30 && /obes|bmi/i.test(lowCond)) {
      reasons.push(`肥胖 BMI ${fmt(m.bmi, 1)}`);
    }

    return { matched: reasons.length > 0, needsManual, reasons };
  }

  function renderPatientBar() {
    const m = calcAdultMetrics();
    const crclCls = m.crcl < 30 || pt.dialysis !== "none" ? "danger" : m.crcl < 60 ? "warn" : "ok";
    const bmiCls = m.bmi >= 30 ? "warn" : "ok";

    $("derivedMetrics").innerHTML = `
      <span class="metric-chip ${crclCls}" title="Cockcroft-Gault (${m.cgWeightLbl})">CrCl: ${fmt(m.crcl, 0)} mL/min</span>
      <span class="metric-chip ${crclCls}" title="CKD-EPI 2021 Race-Free">eGFR: ${fmt(m.egfr, 0)} mL/min/1.73 m²</span>
      <span class="metric-chip" title="理想體重 / 校正體重">IBW ${fmt(m.ibw, 1)} / AdjBW ${fmt(m.adjbw, 1)} kg</span>
      <span class="metric-chip ${bmiCls}">BMI ${fmt(m.bmi, 1)} kg/m² · BSA ${fmt(m.bsa, 2)} m²</span>
    `;

    const alerts = [];
    if (pt.dialysis !== "none") alerts.push({ cls: "danger", text: `透析 (${pt.dialysis})：藥典自動標示透析對應劑量` });
    else if (m.crcl < 30) alerts.push({ cls: "danger", text: "CrCl <30：重度腎損，開啟專論自動鎖定腎調藥列" });
    else if (m.crcl < 60) alerts.push({ cls: "warn", text: "CrCl 30–59：中度腎損，開啟專論自動標示腎調藥" });
    if (pt.liver === "B" || pt.liver === "C") alerts.push({ cls: "danger", text: `Child-Pugh ${pt.liver}：自動標示肝臟調藥` });
    else if (pt.liver === "A") alerts.push({ cls: "warn", text: "Child-Pugh A：輕度肝損提醒" });
    if (m.age >= 65) alerts.push({ cls: "warn", text: `高齡 ${m.age} 歲：自動標示高齡減量提醒` });
    if (m.bmi >= 30) alerts.push({ cls: "info", text: `肥胖 BMI ${fmt(m.bmi, 1)}：注意體重計量` });
    if (pt.preg) alerts.push({ cls: "danger", text: "🤱 孕哺模式：自動置頂標示孕哺安全" });

    $("adultAlerts").innerHTML = alerts.map((a) => `<span class="alert-pill ${a.cls}">${a.text}</span>`).join("");
    // Sync MDCalc suite when patient bar changes
    if (window.MDCALC_SUITE && typeof window.MDCALC_SUITE.onPatientUpdate === "function") {
      window.MDCALC_SUITE.onPatientUpdate(m);
    }
    if (DRUG_INDEX.length) renderDrugGrid();
    if (currentModalDrug) renderDrugModal();
  }

  // --- Data Loading ---
  async function initData() {
    try {
      const [idxRes, metaRes, topIdxRes, topMetaRes, labIdxRes, labMetaRes] = await Promise.all([
        fetch("formulary/data/index.json"),
        fetch("formulary/data/atc_meta.json"),
        fetch("formulary/data/topics_index.json"),
        fetch("formulary/data/topics_meta.json"),
        fetch("formulary/data/labs_index.json"),
        fetch("formulary/data/labs_meta.json"),
      ]);
      DRUG_INDEX = await idxRes.json();
      META = await metaRes.json();
      TOPICS = await topIdxRes.json();
      TOPICS_META = await topMetaRes.json();
      LABS_INDEX = await labIdxRes.json();
      LABS_META = await labMetaRes.json();
      buildAllDrugWordSet(DRUG_INDEX);

      $("badgeDrugs").textContent = DRUG_INDEX.length.toLocaleString();
      $("badgeLabs").textContent = LABS_INDEX.length.toLocaleString();
      $("badgeTopics").textContent = TOPICS.length.toLocaleString();
      $("corpusSubtitle").textContent =
        `收錄 ${DRUG_INDEX.length.toLocaleString()} 種成人藥物 · ${LABS_INDEX.length} 篇檢驗判讀 · ${TOPICS.length.toLocaleString()} 篇成人疾病專論（純本機實證資料庫）`;

      renderAtc1Bar();
      renderLabPanelBar();
      renderLabGrid();
      renderTopicTaxonomy();
      renderDrugGrid();
      renderTopicGrid();
      updateFavAndCompareBadges();
      renderCompareTab();

      const params = new URLSearchParams(location.search);
      if (params.get("tab")) switchTab(params.get("tab"), false);
      if (params.get("q")) {
        drugQuery = params.get("q");
        $("drugLocalFilter").value = drugQuery;
        renderDrugGrid();
      }
    } catch (err) {
      $("drugListGrid").innerHTML = `<div class="card" style="grid-column:1/-1;color:var(--danger);">載入藥典資料失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  async function loadShard(shardKey) {
    const key = shardKey || "OTHER";
    if (SHARD_CACHE[key]) return SHARD_CACHE[key];
    const res = await fetch(`formulary/data/shards/atc_${key}.json`);
    if (!res.ok) throw new Error(`無法載入分片 atc_${key}.json`);
    const data = await res.json();
    SHARD_CACHE[key] = data;
    return data;
  }

  // P0-01: Strict ID + Shard verification — NEVER fall back to first matching record!
  async function getDrugDetail(drugId, shardOrAtc1) {
    const idxEntry = DRUG_INDEX.find((x) => x.id === drugId && (!shardOrAtc1 || x.shard === shardOrAtc1 || x.atc1 === shardOrAtc1));
    if (!idxEntry) return null;
    const key = idxEntry.shard || idxEntry.atc1 || "OTHER";
    const shard = await loadShard(key);
    const detail = shard[drugId] || null;
    if (!detail || detail.id !== drugId || detail.name !== idxEntry.name) {
      return { _mismatch: true, expected: idxEntry.name, got: detail ? detail.name : "null" };
    }
    return detail;
  }

  // --- ATC Level-1 Bar ---
  function renderAtc1Bar() {
    const counts = { ALL: DRUG_INDEX.length };
    for (const d of DRUG_INDEX) counts[d.atc1] = (counts[d.atc1] || 0) + 1;

    const order = ["ALL", "A", "B", "C", "D", "G", "H", "J", "L", "M", "N", "P", "R", "S", "V", "OTHER"];
    const shortZh = {
      ALL: "全部系統",
      A: "A 消化代謝",
      B: "B 血液造血",
      C: "C 心血管",
      D: "D 皮膚",
      G: "G 泌尿生殖",
      H: "H 荷爾蒙",
      J: "J 抗感染",
      L: "L 腫瘤免疫",
      M: "M 骨骼肌肉",
      N: "N 神經系統",
      P: "P 抗寄生蟲",
      R: "R 呼吸系統",
      S: "S 感覺器官",
      V: "V 其他",
      OTHER: "複方/未分類",
    };

    $("atc1Bar").innerHTML = order
      .filter((k) => counts[k] > 0)
      .map(
        (k) =>
          `<button class="filter-btn ${!activeAtcPrefix && activeAtc1 === k ? "active" : ""}" data-atc1="${k}">${shortZh[k]} (${counts[k]})</button>`
      )
      .join("");

    $("atc1Bar").querySelectorAll("[data-atc1]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeAtcPrefix = null;
        $("atcBanner").classList.remove("show");
        activeAtc1 = btn.dataset.atc1;
        drugPage = 1;
        renderAtc1Bar();
        renderDrugGrid();
      });
    });
  }

  // --- Filter & Render Drug Grid ---
  function getFilteredDrugs() {
    const q = drugQuery.trim().toLowerCase();
    let list = DRUG_INDEX.filter((d) => {
      if (activeAtcPrefix) {
        if (!d.atc.some((c) => c.toUpperCase().startsWith(activeAtcPrefix.toUpperCase()))) return false;
      } else if (activeAtc1 !== "ALL" && d.atc1 !== activeAtc1) {
        return false;
      }

      if (activeRoute) {
        // P0-02: Exact canonical route match (Nasal vs Intranasal, Oral vs Inhalation strictly distinct!)
        if (!d.routes.some((r) => r.toLowerCase() === activeRoute.toLowerCase())) return false;
      }

      if (activeFlags.has("bbw") && !d.flags.bbw) return false;
      if (activeFlags.has("renal") && !d.flags.renal) return false;
      if (activeFlags.has("hepatic") && !d.flags.hepatic) return false;
      if (activeFlags.has("preg") && !d.flags.preg) return false;
      if (activeFlags.has("tdm") && !d.flags.tdm) return false;
      if (activeFlags.has("iv") && !d.flags.iv) return false;
      if (activeFlags.has("multi") && d.sources.length < 2) return false;
      if (activeFlags.has("fav") && !favorites.has(d.id)) return false;

      if (q) {
        const hay = `${d.name} ${(d.aliases || []).join(" ")} ${d.brands} ${d.cls} ${d.cls_zh || ""} ${d.atc.join(" ")} ${d.snip} ${d.snip_zh || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (drugSort === "atc") {
      list.sort((a, b) => (a.atc[0] || "ZZZ").localeCompare(b.atc[0] || "ZZZ") || a.name.localeCompare(b.name));
    } else if (drugSort === "sources") {
      list.sort((a, b) => b.sources.length - a.sources.length || a.name.localeCompare(b.name));
    } else {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }

  function renderDrugGrid() {
    const filtered = getFilteredDrugs();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (drugPage > totalPages) drugPage = totalPages;
    const start = (drugPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PAGE_SIZE);
    const m = calcAdultMetrics();

    $("drugCountLabel").textContent = `符合 ${filtered.length.toLocaleString()} 種成人藥物（第 ${drugPage} / ${totalPages} 頁）`;

    if (!pageItems.length) {
      $("drugListGrid").innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;padding:30px;color:var(--text-muted);">查無符合條件的成人藥物，請放寬篩選條件或清除關鍵字。</div>`;
      $("drugPagination").innerHTML = "";
      return;
    }

    $("drugListGrid").innerHTML = pageItems
      .map((d) => {
        const isFav = favorites.has(d.id);
        const isCmp = compareList.some((x) => x.id === d.id);
        const atcExtra = d.atc.length > 2 ? `<span class="badge badge-cat">另有 ${d.atc.length - 2} 項</span>` : "";
        const atcHtml = d.atc.length
          ? d.atc
              .slice(0, 2)
              .map((c) => {
                const c4 = c.slice(0, 5);
                const lbl = (META && META.atc_labels && META.atc_labels[c4]) || c4;
                return `<button type="button" class="badge badge-atc" data-atc-click="${c4}" data-atc-lbl="${escapeHtml(lbl)}" title="點擊反查 ${c4} 同類相似藥物">${c}</button>`;
              })
              .join(" ") + " " + atcExtra
          : '<span class="badge badge-cat">無 ATC</span>';

        const flagPills = [];
        if (d.flags.bbw) flagPills.push('<span class="badge badge-critical">🚨 黑框警訊</span>');
        if (d.flags.renal) {
          const hit = m.crcl < 60 || m.dialysis !== "none";
          const rLbl = d.renal_status === "no_specific_rec" ? "🧪 腎功能：無特定調整建議" : hit ? "🎯 有腎功能相關資料" : "🧪 有腎功能資料";
          flagPills.push(`<span class="badge ${hit && d.renal_status !== "no_specific_rec" ? "badge-critical" : "badge-warning"}">${rLbl}</span>`);
        }
        if (d.flags.hepatic) {
          const hit = m.liver !== "normal";
          const hLbl = d.hepatic_status === "no_specific_rec" ? "🫀 肝功能：無特定調整建議" : hit ? "🎯 有肝功能相關資料" : "🫀 有肝功能資料";
          flagPills.push(`<span class="badge ${hit && d.hepatic_status !== "no_specific_rec" ? "badge-critical" : "badge-warning"}">${hLbl}</span>`);
        }
        if (d.flags.tdm) flagPills.push('<span class="badge badge-ok">⚡ TDM 監測詞</span>');
        if (d.flags.preg) {
          flagPills.push(`<span class="badge ${m.preg ? "badge-critical" : "badge-violet"}">${m.preg ? "🎯 核對孕哺" : "🤱 孕哺資料"}</span>`);
        }

        const routeExtra = d.routes.length > 3 ? `<span class="badge badge-cat">另有 ${d.routes.length - 3} 項</span>` : "";
        const routeHtml = d.routes.slice(0, 3).map((r) => `<span class="badge badge-cat">${escapeHtml(r)}</span>`).join(" ") + " " + routeExtra;
        const srcHtml = d.sources.map(sourceBadgeHtml).join(" ");

        return `
          <div class="drug-card" data-open-drug="${d.id}" data-shard="${d.shard || d.atc1}">
            <div class="drug-card-head">
              <div>
                <div class="drug-card-title">${escapeHtml(d.name)}</div>
                ${d.cls_zh || d.cls ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${escapeHtml(d.cls_zh ? (d.cls ? `${d.cls_zh} · ${d.cls}` : d.cls_zh) : d.cls)}</div>` : ""}
              </div>
              <div class="drug-card-actions">
                <button type="button" class="icon-btn ${isCmp ? "active" : ""}" data-cmp-drug="${d.id}" data-shard="${d.shard || d.atc1}" data-name="${escapeHtml(d.name)}" aria-label="將 ${escapeHtml(d.name)} 加入並排比較" title="加入並排比較">⚖️</button>
                <button type="button" class="icon-btn ${isFav ? "active" : ""}" data-fav-drug="${d.id}" aria-label="收藏 ${escapeHtml(d.name)}" title="加入我的收藏">${isFav ? "★" : "☆"}</button>
              </div>
            </div>
            <div class="drug-card-meta">
              ${atcHtml}
              ${routeHtml}
            </div>
            ${d.snip ? `<div class="drug-card-snip">${escapeHtml(displayLang === "en" ? d.snip : (d.snip_zh || d.snip))}</div>` : ""}
            <div class="drug-card-meta">${flagPills.join(" ")}</div>
            <div class="drug-card-foot">
              <div>${srcHtml}</div>
              <span style="color:var(--primary);font-weight:700;">開啟成人專論 →</span>
            </div>
          </div>
        `;
      })
      .join("");

    $("drugListGrid").querySelectorAll("[data-open-drug]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-atc-click]") || e.target.closest("[data-cmp-drug]") || e.target.closest("[data-fav-drug]")) return;
        openDrugModal(card.dataset.openDrug, card.dataset.shard);
      });
    });
    $("drugListGrid").querySelectorAll("[data-atc-click]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        triggerAtcLookup(btn.dataset.atcClick, btn.dataset.atcLbl);
      });
    });
    $("drugListGrid").querySelectorAll("[data-fav-drug]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleFavorite(btn.dataset.favDrug);
      });
    });
    $("drugListGrid").querySelectorAll("[data-cmp-drug]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleCompare(btn.dataset.cmpDrug, btn.dataset.shard, btn.dataset.name);
      });
    });

    renderPagination("drugPagination", drugPage, totalPages, (p) => {
      drugPage = p;
      renderDrugGrid();
      window.scrollTo({ top: 180, behavior: "smooth" });
    });
  }

  function renderPagination(containerId, current, total, onPage) {
    if (total <= 1) {
      $(containerId).innerHTML = "";
      return;
    }
    const pages = [];
    const add = (p) => { if (!pages.includes(p) && p >= 1 && p <= total) pages.push(p); };
    add(1);
    for (let p = current - 2; p <= current + 2; p++) add(p);
    add(total);

    let html = `<button class="page-btn" ${current <= 1 ? "disabled" : ""} data-pg="${current - 1}">← 上一頁</button>`;
    let prev = 0;
    for (const p of pages) {
      if (prev && p - prev > 1) html += `<span style="color:var(--text-muted);padding:0 4px;">...</span>`;
      html += `<button class="page-btn ${p === current ? "active" : ""}" data-pg="${p}">${p}</button>`;
      prev = p;
    }
    html += `<button class="page-btn" ${current >= total ? "disabled" : ""} data-pg="${current + 1}">下一頁 →</button>`;
    $(containerId).innerHTML = html;
    $(containerId).querySelectorAll("[data-pg]").forEach((b) => {
      b.addEventListener("click", () => onPage(Number(b.dataset.pg)));
    });
  }

  // --- Upgraded ATC Reverse Lookup ---
  function triggerAtcLookup(prefix, label) {
    activeAtcPrefix = String(prefix || "").toUpperCase();
    activeAtc1 = "ALL";
    drugQuery = "";
    $("drugLocalFilter").value = "";
    activeFlags.clear();
    $("flagFilterBar").querySelectorAll("[data-flag]").forEach((b) => b.classList.remove("active"));

    const labels = (META && META.atc_labels) || {};
    const crumb = [];
    if (activeAtcPrefix.length >= 1) crumb.push(`${activeAtcPrefix[0]} (${labels[activeAtcPrefix[0]] || ""})`);
    if (activeAtcPrefix.length >= 3) crumb.push(`${activeAtcPrefix.slice(0, 3)} (${labels[activeAtcPrefix.slice(0, 3)] || ""})`);
    if (activeAtcPrefix.length >= 4) crumb.push(`${activeAtcPrefix.slice(0, 4)} (${labels[activeAtcPrefix.slice(0, 4)] || ""})`);
    if (activeAtcPrefix.length >= 5) crumb.push(`<b>${activeAtcPrefix.slice(0, 5)}</b> (${label || labels[activeAtcPrefix.slice(0, 5)] || ""})`);

    const matchedCount = DRUG_INDEX.filter((d) => d.atc.some((c) => c.startsWith(activeAtcPrefix))).length;
    $("atcBanner").classList.add("show");
    $("atcBannerText").innerHTML = `${crumb.join(" › ")} — <b>共 ${matchedCount} 種同類成人藥物</b>`;
    $("btnAtcExpand3").style.display = activeAtcPrefix.length >= 5 ? "inline-flex" : "none";

    drugPage = 1;
    switchTab("formulary");
    renderAtc1Bar();
    renderDrugGrid();
  }

  function clearAtcLookup() {
    activeAtcPrefix = null;
    activeAtcLabel = "";
    $("atcBanner").classList.remove("show");
    drugPage = 1;
    renderAtc1Bar();
    renderDrugGrid();
  }

  // --- Favorites & Compare ---
  function savePersist() {
    try {
      localStorage.setItem("cpa_adult_favs", JSON.stringify([...favorites]));
      localStorage.setItem("cpa_adult_cmp", JSON.stringify(compareList));
    } catch (_) {}
  }

  function updateFavAndCompareBadges() {
    $("favCountPill").textContent = favorites.size;
    $("badgeCompare").textContent = `${compareList.length} / 3`;
    const tray = $("compareTray");
    if (compareList.length > 0) {
      tray.classList.add("show");
      $("compareTrayText").textContent = `⚖️ 已選 ${compareList.length} 藥：${compareList.map((x) => x.name).join(" vs ")}`;
    } else {
      tray.classList.remove("show");
    }
  }

  function toggleFavorite(drugId) {
    if (favorites.has(drugId)) favorites.delete(drugId);
    else favorites.add(drugId);
    savePersist();
    updateFavAndCompareBadges();
    renderDrugGrid();
    if (currentModalDrug && currentModalDrug.id === drugId) {
      $("btnModalFav").textContent = favorites.has(drugId) ? "★ 已收藏" : "☆ 收藏";
    }
  }

  function toggleCompare(drugId, shard, name) {
    const idx = compareList.findIndex((x) => x.id === drugId);
    if (idx >= 0) {
      compareList.splice(idx, 1);
    } else {
      if (compareList.length >= 3) {
        alert("並排比較器最多支援 3 種成人藥物，請先移除其中一項。");
        return;
      }
      compareList.push({ id: drugId, atc1: shard, name });
    }
    savePersist();
    updateFavAndCompareBadges();
    renderDrugGrid();
    renderCompareTab();
    if (currentModalDrug && currentModalDrug.id === drugId) {
      $("btnModalCompare").textContent = compareList.some((x) => x.id === drugId) ? "✓ 已在比較清單" : "⚖️ 加入比較";
    }
  }

  // --- Drug Detail Modal (Pediatric Hub Visual Standard + Live Patient Matching + Full ZH Translation) ---
  async function openDrugModal(drugId, shardKey) {
    lastFocusEl = document.activeElement;
    modalSectionFilter = "all";
    currentModalTopic = null;
    $("detailModal").classList.add("open");
    $("detailModalTitle").textContent = "載入中...";
    $("detailModalSub").textContent = "";
    $("detailModalBody").innerHTML = '<div style="padding:32px;text-align:center;color:var(--text-muted);">⏳ 正在讀取成人藥典實證專論...</div>';
    $("btnModalCompare").style.display = "inline-flex";
    $("btnModalFav").style.display = "inline-flex";
    $("btnModalClose")?.focus();

    try {
      const detail = await getDrugDetail(drugId, shardKey);
      if (!detail || detail._mismatch) {
        $("detailModalTitle").textContent = "資料對應異常";
        $("detailModalBody").innerHTML = '<div class="note-box danger">資料對應異常，暫不顯示專論。請重新搜尋或點選正確藥品項目。</div>';
        return;
      }
      currentModalDrug = detail;
      renderDrugModal();
    } catch (err) {
      $("detailModalBody").innerHTML = `<div class="note-box danger">讀取失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  function openRawPdfModal(drug, fileObj) {
    $("rawPdfModal").classList.add("open");
    const fmtTag = fileObj.format || (String(fileObj.file || "").toLowerCase().endsWith(".docx") ? "DOCX" : "PDF");
    $("rawPdfTitle").textContent = `查看英文擷取段落（${fileObj.source} · ${fmtTag}）`;
    $("rawPdfSub").textContent = `書目來源：${fileObj.source} ｜ 檔名識別：${fileObj.file} ｜ 格式：${fmtTag}`;

    const matchedBlocks = [];
    for (const [sk, blks] of Object.entries(drug.sections || {})) {
      for (const b of blks) {
        if (b.file === fileObj.file) {
          matchedBlocks.push({ section: sk, text: b.text });
        }
      }
    }

    let html = `
      <div class="note-box info" style="margin-top:0;margin-bottom:14px;">
        以下為本系統從 <code>${escapeHtml(fileObj.file)}</code>（${escapeHtml(fmtTag)}）擷取之<strong>英文實證段落</strong>供臨床核對；完整原文請透過所屬機構合法授權資料庫查閱。
      </div>
    `;
    if (matchedBlocks.length) {
      html += matchedBlocks
        .map(
          (b) => `
        <div class="modal-section">
          <h4 class="modal-section-title" style="text-transform:uppercase;">📄 ${escapeHtml(b.section)}</h4>
          <div class="source-text">${highlightClinicalText(b.text)}</div>
        </div>
      `
        )
        .join("");
    } else {
      html += '<div class="note-box">此來源段落已與主來源整合，請參閱主專論英文原文。</div>';
    }
    $("rawPdfBody").innerHTML = html;
    $("btnRawPdfClose")?.focus();
  }

  function renderDrugModal() {
    const d = currentModalDrug;
    if (!d) return;

    const isZh = displayLang === "zh";
    const m = calcAdultMetrics();
    const dFlags = d.flags || (DRUG_INDEX.find((x) => x.id === d.id) || {}).flags || {};

    $("detailModalTitle").textContent = d.name;
    $("detailModalSub").textContent = [d.cls_zh || "", d.cls || "", d.brands ? `商品名：${d.brands}` : ""].filter(Boolean).join(" · ") || "成人臨床實證藥典專論";

    $("btnModalFav").textContent = favorites.has(d.id) ? "★ 已收藏" : "☆ 收藏";
    $("btnModalCompare").textContent = compareList.some((x) => x.id === d.id) ? "✓ 已在比較清單" : "⚖️ 加入比較";

    // ATC Reverse Lookup Buttons with sibling count
    const atcBtns = d.atc.length
      ? d.atc
          .map((c) => {
            const c4 = c.slice(0, 5);
            const lbl = (META && META.atc_labels && META.atc_labels[c4]) || c4;
            const cnt = DRUG_INDEX.filter((x) => x.atc.some((ac) => ac.startsWith(c4))).length;
            return `<button class="badge badge-atc" data-modal-atc="${c4}" data-modal-atclbl="${escapeHtml(lbl)}" title="點擊反查 ${c4} 同類相似藥物">${c} (${escapeHtml(lbl)} · ${cnt}藥)</button>`;
          })
          .join(" ")
      : '<span class="badge badge-cat">無 ATC 碼</span>';

    const routesHtml = d.routes.length
      ? d.routes.map((r) => `<span class="badge badge-cat">${escapeHtml(r)}</span>`).join(" ")
      : '<span class="badge badge-cat">詳見劑量表</span>';

    const dddHtml = d.ddd && d.ddd.length
      ? `<span><b>📏 WHO DDD：</b> ${d.ddd.map((x) => `<span class="badge badge-info">${escapeHtml(x)}</span>`).join(" ")}</span>`
      : "";

    const prohibHtml = d.prohibited_routes && d.prohibited_routes.length
      ? `<span><b>⛔ 明確禁用途徑：</b> ${d.prohibited_routes.map((r) => `<span class="badge badge-critical">${escapeHtml(r)}</span>`).join(" ")}</span>`
      : "";

    let html = `
      <div class="meta-strip">
        <span><b>🧬 ATC 反查：</b> ${atcBtns}</span>
        ${dddHtml}
        <span style="margin-left:auto;"><b>💉 正向途徑：</b> ${routesHtml}</span>
        ${prohibHtml}
        <button type="button" class="float-trigger-btn" id="btnDrugFloatExplain">🔍 點擊放大・超白話逐句詳解</button>
      </div>
      <div class="anchor-grid-3">
        <div class="anchor-card"><div class="anchor-card-lbl">💊 藥理分類與途徑</div><div class="anchor-card-val">${escapeHtml(d.cls_zh || d.cls || "成人用藥")} · ${escapeHtml((d.routes || []).join(", ") || "詳見劑量表")}</div></div>
        <div class="anchor-card"><div class="anchor-card-lbl">🧪 肝腎／TDM 標記</div><div class="anchor-card-val">${[dFlags.renal ? "有腎調藥" : "", dFlags.hepatic ? "有肝調藥" : "", dFlags.tdm ? "TDM 監測" : ""].filter(Boolean).join(" · ") || "依標準成人劑量"}</div></div>
        <div class="anchor-card"><div class="anchor-card-lbl">🚨 安全警訊等級</div><div class="anchor-card-val">${dFlags.bbw ? "🚨 含黑框警訊 (BBW)" : dFlags.preg ? "🤱 含孕哺警訊" : "請核對禁忌與交互作用"}</div></div>
      </div>
      ${buildFiveStepSvg([
        { title: "1. 核對適應症", sub: d.cls_zh || "成人實證用途" },
        { title: "2. 確認給藥途徑", sub: (d.routes || []).slice(0, 2).join("/") || "依仿單" },
        { title: "3. 病人肝腎比對", sub: `CrCl ${fmt(m.crcl, 0)} / ${m.liver === "normal" ? "肝正常" : "CP-" + m.liver}` },
        { title: "4. 防呆禁忌核對", sub: dFlags.bbw ? "必看黑框警訊" : "禁忌與交互作用" },
        { title: "5. 療效與 TDM", sub: dFlags.tdm ? "追蹤血中濃度" : "監測臨床指標" },
      ])}
    `;

    // Amber Guardrail Box (strictly derived from this drug's own prohibited_routes / boxed_warning / contraindicated adj rows / safety_bullets)
    const guardItems = [];
    if (d.prohibited_routes && d.prohibited_routes.length) guardItems.push(`⛔ 明確禁用途徑：${d.prohibited_routes.join(", ")}`);
    if (dFlags.bbw && d.sections && d.sections.boxed_warning && d.sections.boxed_warning.length) {
      guardItems.push(`🚨 黑框警訊：${trimCompleteSentence(d.sections.boxed_warning[0].text, 160)}`);
    }
    (d.adj_table || []).filter((r) => /contraindicat|avoid use|do not use/i.test(r.action || "")).slice(0, 2).forEach((r) => {
      guardItems.push(`🧪 ${r.cond_zh || r.cond}：${r.action_zh || r.action}`);
    });
    if (!guardItems.length && d.safety_bullets && d.safety_bullets.length) {
      guardItems.push(`⚠️ ${d.safety_bullets[0].text_zh || d.safety_bullets[0].text}`);
    }
    if (guardItems.length) {
      html += `<div class="guardrail-box"><div class="guardrail-title">🛡️ 臨床防呆鐵則（源自本藥實證警訊）</div><ul class="bullet-list">${guardItems.map((g) => `<li>${highlightClinicalText(g)}</li>`).join("")}</ul></div>`;
    }

    // Same-class ATC4 Siblings quick switcher strip inside modal!
    if (d.atc4 && d.atc4.length) {
      const c4 = d.atc4[0];
      const siblings = DRUG_INDEX.filter((x) => x.id !== d.id && x.atc.some((ac) => ac.startsWith(c4))).slice(0, 10);
      if (siblings.length) {
        html += `
          <div class="atc-sibling-strip">
            <strong style="color:var(--accent);">🧬 同類相似藥物 (${escapeHtml(c4)})：</strong>
            ${siblings.map((s) => `<button class="sibling-chip" data-jump-drug="${s.id}" data-jump-shard="${s.shard || s.atc1}">${escapeHtml(s.name)}</button>`).join("")}
            <button class="badge badge-atc" style="margin-left:auto;" data-modal-atc="${c4}" data-modal-atclbl="${escapeHtml((META && META.atc_labels && META.atc_labels[c4]) || c4)}">查看全部同類 →</button>
          </div>
        `;
      }
    }

    // --- P0-04: LIVE PATIENT PARAMETER MATCHING BOX (ALL matched rows shown, never silently truncated!) ---
    const adjRows = d.adj_table || [];
    const matchedRows = [];
    const manualRows = [];
    adjRows.forEach((r, idx) => {
      const res = matchAdjRowToPatient(r, m);
      if (res.matched) matchedRows.push({ row: r, idx, reasons: res.reasons });
      else if (res.needsManual) manualRows.push({ row: r, idx });
    });

    const hasPregMatch = m.preg && d.sections.pregnancy_lactation && d.sections.pregnancy_lactation.length;
    const isCriticalPt = m.crcl < 30 || m.dialysis !== "none" || m.liver === "B" || m.liver === "C" || m.preg;

    if (matchedRows.length || manualRows.length || hasPregMatch) {
      html += `
        <div class="pt-match-card ${isCriticalPt ? "danger" : "warn"}">
          <div class="pt-match-title">
            <span>🎯 當前病人參數即時對應核對</span>
            <span class="badge badge-info">CrCl ${fmt(m.crcl, 1)} mL/min · eGFR ${fmt(m.egfr, 1)} mL/min/1.73 m² · ${m.age}歲 · ${m.liver === "normal" ? "肝正常" : "Child-Pugh " + m.liver}${m.dialysis !== "none" ? " · " + m.dialysis : ""}${m.preg ? " · 孕哺" : ""}</span>
          </div>
          <ul class="bullet-list">
            ${matchedRows
              .map(
                (mr) => `
              <li>
                <span class="badge badge-ok" style="margin-right:6px;">✅ ${escapeHtml(mr.reasons.join(" / "))}</span>
                <b>${escapeHtml(getLocalizedRaw(mr.row.cond, displayLang === "en" ? "en" : "zh", mr.row.cond_zh))}：</b>
                ${highlightClinicalText(getLocalizedRaw(mr.row.action, displayLang === "en" ? "en" : "zh", mr.row.action_zh))}
              </li>
            `
              )
              .join("")}
            ${
              manualRows.length
                ? `<li><span class="badge badge-warning" style="margin-right:6px;">⚠️ 需人工確認</span>另有 ${manualRows.length} 筆腎／肝／透析條件未具明確數值邊界，請核對下方完整調整表。</li>`
                : ""
            }
            ${
              hasPregMatch
                ? `<li><span class="badge badge-violet" style="margin-right:6px;">🤱 孕哺模式</span>${highlightClinicalText(getLocalizedRaw(d.sections.pregnancy_lactation[0].text, displayLang === "en" ? "en" : "zh"))}</li>`
                : ""
            }
          </ul>
        </div>
      `;
    }

    // Section Filter Pills
    const availExtra = EXTRA_SECTIONS.filter((sd) => d.sections[sd.key] && d.sections[sd.key].length);
    html += `
      <div class="stage-pills">
        <button class="stage-btn ${modalSectionFilter === "all" ? "active" : ""}" data-msec="all">📄 完整專論</button>
        ${d.dosing_table && d.dosing_table.length ? `<button class="stage-btn ${modalSectionFilter === "dosing" ? "active" : ""}" data-msec="dosing">💊 成人劑量表</button>` : ""}
        ${adjRows.length ? `<button class="stage-btn ${modalSectionFilter === "adj" ? "active" : ""}" data-msec="adj">🧪 肝腎/透析調整表${matchedRows.length ? " (" + matchedRows.length + "符合)" : ""}</button>` : ""}
        ${d.safety_bullets && d.safety_bullets.length ? `<button class="stage-btn ${modalSectionFilter === "safety" ? "active" : ""}" data-msec="safety">⚠️ 禁忌與警訊</button>` : ""}
        ${availExtra.map((sd) => `<button class="stage-btn ${modalSectionFilter === sd.key ? "active" : ""}" data-msec="${sd.key}">${sd.icon} ${sd.short}</button>`).join("")}
      </div>
    `;

    // 1. Structured Adult Dosing Table (Keep disease/indication names in crisp English as requested!)
    if ((modalSectionFilter === "all" || modalSectionFilter === "dosing") && d.dosing_table && d.dosing_table.length) {
      html += `
        <div class="modal-section eval">
          <h3 class="modal-section-title">💊 ${isZh ? "成人實證劑量對照表（依適應症／途徑）" : "Adult Evidence-Based Dosing Table"}</h3>
          <div class="modal-table-wrap">
            <table class="modal-table">
              <thead>
                <tr>
                  <th>${isZh ? "適應症／臨床情境 (Indication)" : "Indication"}</th>
                  <th>${isZh ? "途徑" : "Route"}</th>
                  <th>${isZh ? "實證建議劑量、頻次與上限" : "Recommended Dose, Frequency & Max"}</th>
                </tr>
              </thead>
              <tbody>
                ${d.dosing_table
                  .map(
                    (r) => `
                  <tr>
                    <td class="col-ind">${escapeHtml(r.ind)}</td>
                    <td class="col-route"><span class="badge badge-info">${escapeHtml(r.route)}</span></td>
                    <td>${renderLocalizedBlock(r.dose, displayLang, r.dose_zh)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // 2. Structured Renal / Hepatic / Dialysis Adjustment Table (with Live Patient Row Glow!)
    if ((modalSectionFilter === "all" || modalSectionFilter === "adj") && adjRows.length) {
      html += `
        <div class="modal-section adj">
          <h3 class="modal-section-title">🧪 ${isZh ? "肝腎功能、透析與特殊族群劑量調整表" : "Renal, Hepatic, Dialysis & Special Population Adjustments"}</h3>
          <div class="modal-table-wrap">
            <table class="modal-table">
              <thead>
                <tr>
                  <th>${isZh ? "腎／肝功能或特殊狀態" : "Condition / Impairment"}</th>
                  <th>${isZh ? "實證劑量調整建議" : "Recommended Adjustment"}</th>
                </tr>
              </thead>
              <tbody>
                ${adjRows
                  .map((r) => {
                    const res = matchAdjRowToPatient(r, m);
                    const isMatch = res.matched;
                    return `
                    <tr class="${isMatch ? "matched-patient-row" : ""}">
                      <td class="col-cond">
                        ${highlightClinicalText(getLocalizedRaw(r.cond, displayLang === "en" ? "en" : "zh", r.cond_zh))}
                        ${isMatch ? `<div style="margin-top:4px;"><span class="badge badge-ok">✅ ${escapeHtml(res.reasons[0])}</span></div>` : res.needsManual ? `<div style="margin-top:4px;"><span class="badge badge-warning">⚠️ 需人工確認</span></div>` : ""}
                      </td>
                      <td>${renderLocalizedBlock(r.action, displayLang, r.action_zh)}</td>
                    </tr>
                  `;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // 3. Contraindications & Adult Safety Alerts (Pediatric Hub Pink Box + White Rounded Cards!)
    if ((modalSectionFilter === "all" || modalSectionFilter === "safety") && d.safety_bullets && d.safety_bullets.length) {
      html += `
        <div class="modal-section safety">
          <h3 class="modal-section-title">⚠️ ${isZh ? "黑框警訊、禁忌症與成人安全警訊" : "Boxed Warnings, Contraindications & Safety Alerts"}</h3>
          <ul class="bullet-list">
            ${d.safety_bullets.map((b) => `<li>${renderLocalizedBlock(b.text, displayLang, b.text_zh)}</li>`).join("")}
          </ul>
        </div>
      `;
    }

    // 4. Extra Clinical Sections (All 14 sections unlocked; redundant narrative sections collapsed in 'all' view!)
    for (const sd of availExtra) {
      if (modalSectionFilter !== "all" && modalSectionFilter !== sd.key) continue;
      const forceEnInd = sd.key === "indications" && displayLang === "zh";
      const sectionLang = forceEnInd ? "en" : displayLang;
      const innerBlocks = d.sections[sd.key]
        .map(
          (blk) => `
        <div style="margin-bottom:10px;">
          <div style="margin-bottom:6px;">${sourceBadgeHtml(blk.source)}</div>
          ${renderRichBulletCards(blk.text, sectionLang, blk.text_zh)}
        </div>
      `
        )
        .join("");
      const bodyHtml = sd.narrative && modalSectionFilter === "all"
        ? `<details class="collapsible-narrative"><summary>📖 展開「${sd.short}」完整原始段落（共 ${d.sections[sd.key].length} 個來源）</summary><div style="margin-top:8px;">${innerBlocks}</div></details>`
        : innerBlocks;
      html += `
        <div class="modal-section ${sd.cls}">
          <h3 class="modal-section-title">${sd.icon} ${sd.title}</h3>
          ${forceEnInd ? '<div style="font-size:12px;color:var(--text-muted);margin-bottom:6px;">ℹ️ 適應症與病名依臨床慣例以英文原文呈現。</div>' : ""}
          ${bodyHtml}
        </div>
      `;
    }

    // 5. Bottom "查看英文擷取段落" Bar (No local disk paths exposed; honest format PDF/DOCX!)
    if (d.files && d.files.length) {
      html += `
        <div class="pdf-links-bar">
          <strong>📄 查看英文擷取段落（來源書目核對）：</strong>
          ${d.files
            .map((f, i) => {
              const cls = f.source === "UpToDate" ? "utd" : f.source === "Micromedex" ? "mmx" : "";
              const fmtTag = String(f.file || "").toLowerCase().endsWith(".docx") ? "DOCX" : "PDF";
              return `<button type="button" class="pdf-link-btn ${cls}" data-open-rawpdf="${i}">📄 ${escapeHtml(f.source)} (${fmtTag})：${escapeHtml(f.file.replace(/\.(pdf|docx)$/i, ""))}</button>`;
            })
            .join("")}
        </div>
      `;
    }

    $("detailModalBody").innerHTML = html;

    // Bind interactive modal controls
    $("detailModalBody").querySelectorAll("[data-msec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        modalSectionFilter = btn.dataset.msec;
        renderDrugModal();
      });
    });
    $("detailModalBody").querySelectorAll("[data-modal-atc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeDetailModal();
        triggerAtcLookup(btn.dataset.modalAtc, btn.dataset.modalAtclbl);
      });
    });
    $("detailModalBody").querySelectorAll("[data-jump-drug]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openDrugModal(btn.dataset.jumpDrug, btn.dataset.jumpShard);
      });
    });
    $("detailModalBody").querySelectorAll("[data-open-rawpdf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fObj = d.files[Number(btn.dataset.openRawpdf)];
        if (fObj) openRawPdfModal(d, fObj);
      });
    });
    $("btnDrugFloatExplain")?.addEventListener("click", () => {
      const items = [];
      (d.dosing_table || []).slice(0, 4).forEach((r) => items.push({ lbl: `💊 ${r.ind} (${r.route})`, en: r.dose, zh: r.dose_zh || "" }));
      (d.adj_table || []).slice(0, 4).forEach((r) => items.push({ lbl: `🧪 ${r.cond_zh || r.cond}`, en: r.action, zh: r.action_zh || "" }));
      (d.safety_bullets || []).slice(0, 4).forEach((b) => items.push({ lbl: "⚠️ 安全警訊", en: b.text, zh: b.text_zh || "" }));
      openFloatExplain(`${d.name} 超白話逐句詳解`, items);
    });
  }

  function closeDetailModal() {
    closeFloatExplain();
    $("detailModal").classList.remove("open");
    currentModalDrug = null;
    currentModalLab = null;
    currentModalTopic = null;
    if (lastFocusEl && typeof lastFocusEl.focus === "function") lastFocusEl.focus();
  }

  // --- Side-by-Side 3-Drug Comparator (Full sections, NO 750-char mid-word cut!) ---
  async function renderCompareTab() {
    if (!compareList.length) {
      $("compareContent").innerHTML = `
        <div class="card" style="text-align:center;padding:36px;color:var(--text-muted);">
          尚未選擇任何成人藥物。<br/>
          請點擊下方按鈕前往藥典並點擊卡片上的「⚖️」加入比較（最多 3 藥）。<br/>
          <button type="button" id="btnEmptyPickDrug" class="filter-btn active" style="margin-top:12px;">📖 選擇藥品</button>
        </div>
      `;
      $("btnEmptyPickDrug")?.addEventListener("click", () => switchTab("formulary"));
      return;
    }

    $("compareContent").innerHTML = '<div class="card" style="text-align:center;padding:28px;color:var(--text-muted);">⏳ 正在載入並排比較資料...</div>';

    try {
      const details = await Promise.all(compareList.map((item) => getDrugDetail(item.id, item.atc1)));
      const valid = details.filter(Boolean);
      const cmpRows = [
        { key: "atc", lbl: "WHO ATC / 分類", fn: (d) => `${d.atc.join(", ") || "—"}<br/><small>${escapeHtml(d.cls || "")}</small>` },
        { key: "boxed_warning", lbl: "🚨 黑框警訊" },
        { key: "adult_dosing", lbl: "💊 成人劑量" },
        { key: "renal_adj", lbl: "🧪 腎臟與透析調藥" },
        { key: "hepatic_adj", lbl: "🫀 肝臟調藥" },
        { key: "geriatric_obesity", lbl: "👴 高齡／肥胖" },
        { key: "contraindications", lbl: "⛔ 禁忌症" },
        { key: "interactions", lbl: "🔄 藥物交互作用" },
        { key: "pregnancy_lactation", lbl: "🤱 懷孕與哺乳" },
        { key: "monitoring", lbl: "📊 監測與 TDM" },
      ];

      const colW = Math.floor(82 / valid.length);
      let html = `
        <div class="table-wrap">
          <table class="cmp-table">
            <thead>
              <tr>
                <th style="width:18%">比較項目</th>
                ${valid
                  .map(
                    (d) => `
                  <th style="width:${colW}%">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                      <span style="cursor:pointer;text-decoration:underline;" data-cmp-open="${d.id}" data-cmp-shard="${d.shard || d.atc1}">${escapeHtml(d.name)}</span>
                      <button class="icon-btn" data-rm-cmp="${d.id}" title="移除">✕</button>
                    </div>
                    <div style="margin-top:4px;">${d.sources.map(sourceBadgeHtml).join(" ")}</div>
                  </th>
                `
                  )
                  .join("")}
              </tr>
            </thead>
            <tbody>
              ${cmpRows
                .map((row) => {
                  const cells = valid
                    .map((d) => {
                      if (row.fn) return `<td>${row.fn(d)}</td>`;
                      const blks = d.sections[row.key];
                      if (!blks || !blks.length) return `<td style="color:var(--text-muted);">未收錄</td>`;
                      // Show ALL sources without arbitrary 750-char mid-word slicing!
                      const fullTxt = blks.map((b) => `[${b.source}] ${b.text}`).join("\n");
                      const fullZh = blks.map((b) => b.text_zh ? `[${b.source}] ${b.text_zh}` : "").filter(Boolean).join("\n");
                      const shortTxt = trimCompleteSentence(fullTxt, 520);
                      const shortZh = fullZh ? trimCompleteSentence(fullZh, 360) : "";
                      const isLong = fullTxt.length > shortTxt.length + 20;
                      return `<td>
                        ${renderLocalizedBlock(shortTxt, displayLang, shortZh)}
                        ${isLong ? `<details style="margin-top:6px;"><summary style="cursor:pointer;color:var(--primary);font-weight:700;font-size:12px;">展開完整內容（共 ${blks.length} 個來源）</summary><div style="margin-top:6px;">${renderLocalizedBlock(fullTxt, displayLang, fullZh)}</div></details>` : ""}
                      </td>`;
                    })
                    .join("");
                  return `<tr><td class="row-lbl">${row.lbl}</td>${cells}</tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `;
      $("compareContent").innerHTML = html;
      $("compareContent").querySelectorAll("[data-rm-cmp]").forEach((btn) => {
        btn.addEventListener("click", () => {
          compareList = compareList.filter((x) => x.id !== btn.dataset.rmCmp);
          savePersist();
          updateFavAndCompareBadges();
          renderDrugGrid();
          renderCompareTab();
        });
      });
      $("compareContent").querySelectorAll("[data-cmp-open]").forEach((el) => {
        el.addEventListener("click", () => openDrugModal(el.dataset.cmpOpen, el.dataset.cmpShard));
      });
    } catch (err) {
      $("compareContent").innerHTML = `<div class="note-box danger">載入比較資料失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  // --- Lab Interpretation Monographs (UpToDate Adult Lab Panel, Table-Verified DOCX) ---
  async function loadLabShard(panelKey) {
    if (LAB_SHARD_CACHE[panelKey]) return LAB_SHARD_CACHE[panelKey];
    const res = await fetch(`formulary/data/labs_shards/lab_${panelKey}.json`);
    if (!res.ok) throw new Error(`無法載入檢驗分片 lab_${panelKey}.json`);
    const data = await res.json();
    LAB_SHARD_CACHE[panelKey] = data;
    return data;
  }

  function renderLabPanelBar() {
    if (!$("labPanelBar") || !LABS_META) return;
    const btns = [`<button type="button" class="filter-btn ${activeLabPanel === "ALL" ? "active" : ""}" data-lpanel="ALL">全部系統 (${LABS_META.total})</button>`];
    for (const p of LABS_META.panels) {
      btns.push(`<button type="button" class="filter-btn ${activeLabPanel === p.slug ? "active" : ""}" data-lpanel="${escapeHtml(p.slug)}">${escapeHtml(p.zh)} (${p.count})</button>`);
    }
    $("labPanelBar").innerHTML = btns.join("");
    $("labPanelBar").querySelectorAll("[data-lpanel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeLabPanel = btn.dataset.lpanel;
        labPage = 1;
        renderLabPanelBar();
        renderLabGrid();
      });
    });
  }

  function renderLabGrid() {
    if (!$("labListGrid")) return;
    const q = labQuery.trim().toLowerCase();
    const filtered = LABS_INDEX.filter((item) => {
      if (activeLabPanel !== "ALL" && item.panel !== activeLabPanel) return false;
      if (q) {
        const hay = `${item.title} ${item.title_zh || ""} ${item.panel_zh} ${item.panel_en} ${(item.keywords || []).join(" ")} ${item.snip} ${item.snip_zh || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / LAB_PAGE_SIZE));
    if (labPage > totalPages) labPage = totalPages;
    const pageItems = filtered.slice((labPage - 1) * LAB_PAGE_SIZE, labPage * LAB_PAGE_SIZE);
    $("labCountLabel").textContent = `共 ${filtered.length} 篇成人檢驗判讀個論（第 ${labPage} / ${totalPages} 頁）`;

    if (!pageItems.length) {
      $("labListGrid").innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;padding:28px;color:var(--text-muted);">查無符合條件的檢驗個論，請放寬關鍵字或切換系統。</div>`;
      $("labPagination").innerHTML = "";
      return;
    }

    $("labListGrid").innerHTML = pageItems
      .map(
        (item) => `
      <div class="drug-card" data-open-lab="${escapeHtml(item.id)}" data-lab-panel="${escapeHtml(item.panel)}">
        <div class="drug-card-head">
          <div>
            <div class="drug-card-title">${escapeHtml(displayLang === "en" ? item.title : (item.title_zh || item.title))}</div>
            ${item.title_zh && displayLang !== "en" ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${escapeHtml(item.title)}</div>` : ""}
          </div>
          <span class="badge badge-info">UpToDate</span>
        </div>
        <div class="drug-card-meta">
          <span class="badge badge-violet">${escapeHtml(item.panel_zh)}</span>
          ${item.table_count ? `<span class="badge badge-ok">📊 ${item.table_count} 表對齊</span>` : ""}
          ${item.quarantined_tables ? `<span class="badge badge-critical">⚠️ ${item.quarantined_tables} 表核對中</span>` : ""}
          <span class="badge badge-cat">DOCX</span>
          ${item.updated ? `<span class="badge badge-cat">${escapeHtml(item.updated)}</span>` : ""}
        </div>
        <div class="drug-card-snip">${escapeHtml(displayLang === "en" ? item.snip : (item.snip_zh || item.snip))}</div>
        <div class="drug-card-foot">
          <span>${escapeHtml(item.panel_en)}</span>
          <span style="color:var(--primary);font-weight:700;">開啟判讀流程 →</span>
        </div>
      </div>
    `
      )
      .join("");

    $("labListGrid").querySelectorAll("[data-open-lab]").forEach((card) => {
      card.addEventListener("click", () => openLabModal(card.dataset.openLab, card.dataset.labPanel));
    });

    renderPagination("labPagination", labPage, totalPages, (p) => {
      labPage = p;
      renderLabGrid();
    });
  }

  async function openLabModal(labId, panelKey) {
    lastFocusEl = document.activeElement;
    currentModalDrug = null;
    currentModalTopic = null;
    currentModalLab = null;
    $("detailModal").classList.add("open");
    $("detailModalTitle").textContent = "載入中...";
    $("detailModalSub").textContent = "";
    $("detailModalBody").innerHTML = '<div style="padding:32px;text-align:center;color:var(--text-muted);">⏳ 正在讀取 UpToDate 成人檢驗判讀個論...</div>';
    $("btnModalCompare").style.display = "none";
    $("btnModalFav").style.display = "none";
    $("btnModalClose")?.focus();

    try {
      const idxEntry = LABS_INDEX.find((x) => x.id === labId);
      const pKey = panelKey || (idxEntry && idxEntry.panel) || "hematology";
      const shard = await loadLabShard(pKey);
      const detail = shard[labId];
      if (!detail || detail.id !== labId) {
        $("detailModalTitle").textContent = "資料對應異常";
        $("detailModalBody").innerHTML = '<div class="note-box danger">資料對應異常，暫不顯示檢驗個論。</div>';
        return;
      }
      currentModalLab = detail;
      renderLabModalContent();
    } catch (err) {
      $("detailModalBody").innerHTML = `<div class="note-box danger">讀取失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  function renderLabModalContent() {
    const lab = currentModalLab;
    if (!lab) return;
    $("detailModalTitle").textContent = displayLang === "en" ? lab.title : (lab.title_zh || lab.title);
    $("detailModalSub").textContent = `${lab.title} · UpToDate 成人檢驗判讀 · ${lab.panel_zh} (${lab.panel_en})${lab.updated ? " · " + lab.updated : ""}`;

    let html = `
      <div class="meta-strip">
        <span><b>🔬 檢驗系統：</b> <span class="badge badge-violet">${escapeHtml(lab.panel_zh)}</span></span>
        <span><b>📄 格式：</b> <span class="badge badge-info">UpToDate DOCX（表格已通過欄數檢核）</span></span>
        ${(lab.keywords || []).length ? `<span><b>🏷️ 關聯指標：</b> ${(lab.keywords || []).slice(0, 6).map((k) => `<span class="badge badge-cat">${escapeHtml(k)}</span>`).join(" ")}</span>` : ""}
        <button type="button" class="float-trigger-btn" id="btnLabFloatExplain">🔍 點擊放大・超白話逐句詳解</button>
      </div>
      ${buildFiveStepSvg([
        { title: "1. 確認異常數值", sub: lab.panel_zh },
        { title: "2. 排除檢體干擾", sub: "核對參考區間" },
        { title: "3. 依流程分層", sub: "初步評估與鑑別" },
        { title: "4. 追查藥物/病因", sub: "整合病史與用藥" },
        { title: "5. 處置與追蹤", sub: "依指引安排複驗" },
      ])}
    `;

    for (const sec of lab.sections || []) {
      const cls = /algorithm|approach|evaluation/i.test(sec.heading) ? "eval" : /reference|range/i.test(sec.heading) ? "ok" : /pitfall|limit|interf/i.test(sec.heading) ? "adj" : "";
      const hZh = sec.heading_zh || "";
      const headingHtml = displayLang === "en" || !hZh
        ? escapeHtml(sec.heading)
        : displayLang === "zh"
          ? escapeHtml(hZh)
          : `${escapeHtml(hZh)} <small style="font-weight:500;opacity:0.8;">(${escapeHtml(sec.heading)})</small>`;
      html += `<div class="modal-section ${cls}"><h3 class="modal-section-title">🔬 ${headingHtml}</h3>`;
      if (sec.paragraphs && sec.paragraphs.length) {
        const pZhArr = sec.paragraphs_zh || [];
        html += `<ul class="bullet-list">${sec.paragraphs.map((p, idx) => `<li>${renderLocalizedBlock(p, displayLang, pZhArr[idx] || "")}</li>`).join("")}</ul>`;
      }
      for (const tbl of sec.tables || []) {
        if (tbl.quarantined) {
          html += `<div class="note-box danger">⚠️ 此表格欄位對應異常，已安全隔離不予展示，請查閱授權原檔。</div>`;
          continue;
        }
        const hZhArr = tbl.headers_zh || [];
        const rZhArr = tbl.rows_zh || [];
        const fnZhArr = tbl.footnotes_zh || [];
        html += `<div class="lab-table-wrap"><table class="lab-table"><thead><tr>${tbl.headers.map((h, hi) => {
          const hz = hZhArr[hi] || "";
          const lbl = displayLang === "en" || !hz ? escapeHtml(h) : displayLang === "zh" ? escapeHtml(hz) : `${escapeHtml(hz)}<br/><small style="opacity:0.75;">${escapeHtml(h)}</small>`;
          return `<th>${lbl}</th>`;
        }).join("")}</tr></thead><tbody>`;
        (tbl.rows || []).forEach((r, ri) => {
          const rz = rZhArr[ri] || [];
          html += `<tr>${r.map((c, ci) => {
            const cz = rz[ci] || "";
            return `<td>${cz ? renderLocalizedBlock(c, displayLang, cz) : highlightClinicalText(c)}</td>`;
          }).join("")}</tr>`;
        });
        html += `</tbody></table>`;
        if (tbl.footnotes && tbl.footnotes.length) {
          html += `<div class="lab-fn">${tbl.footnotes.map((fn, fi) => renderLocalizedBlock(fn, displayLang, fnZhArr[fi] || "")).join("<br/>")}</div>`;
        }
        html += `</div>`;
      }
      html += `</div>`;
    }

    html += `<div class="source-tag"><b>書目來源：</b>UpToDate Lab Interpretation · <code>${escapeHtml(lab.file)}</code>（DOCX 表格已完成 <code>w:gridSpan</code> / <code>w:vMerge</code> 二維格線展開；本機離線呈現，不外傳任何內容）</div>`;
    $("detailModalBody").innerHTML = html;
    $("btnLabFloatExplain")?.addEventListener("click", () => {
      const items = [];
      (lab.sections || []).forEach((sec) => {
        const pzs = sec.paragraphs_zh || [];
        (sec.paragraphs || []).slice(0, 3).forEach((p, idx) => {
          items.push({ lbl: `🔬 ${sec.heading_zh || sec.heading}`, en: p, zh: pzs[idx] || "" });
        });
      });
      openFloatExplain(`${lab.title_zh || lab.title} 逐句詳解`, items);
    });
  }

  // --- UpToDate-Style 2-Level Adult Disease & Symptom Topics Library (3,911 Unique Topics, 18 Specialties) ---
  async function loadTopicShard(specSlug) {
    if (TOPIC_SHARD_CACHE[specSlug]) return TOPIC_SHARD_CACHE[specSlug];
    const res = await fetch(`formulary/data/topics_shards/spec_${specSlug}.json`);
    if (!res.ok) throw new Error(`無法載入專論分片 spec_${specSlug}.json`);
    const data = await res.json();
    TOPIC_SHARD_CACHE[specSlug] = data;
    return data;
  }

  function renderTopicTaxonomy() {
    if (!TOPICS_META || !$("topicSpecGrid")) return;

    // Breadcrumb
    const specObj = activeTopicSpec !== "ALL" ? TOPICS_META.specialties.find((s) => s.slug === activeTopicSpec) : null;
    let crumb = `<button type="button" class="crumb-btn ${activeTopicSpec === "ALL" ? "active" : ""}" data-crumb="ALL">🏠 全部 18 大專科 (${TOPICS_META.total.toLocaleString()})</button>`;
    if (specObj) {
      crumb += `<span>›</span><button type="button" class="crumb-btn ${activeTopicSub === "ALL" ? "active" : ""}" data-crumb-spec="${escapeHtml(specObj.slug)}">${escapeHtml(specObj.zh)} (${specObj.count})</button>`;
      if (activeTopicSub !== "ALL") {
        crumb += `<span>›</span><span class="badge badge-info">${escapeHtml(activeTopicSub)}</span>`;
      }
    }
    $("topicBreadcrumb").innerHTML = crumb;
    $("topicBreadcrumb").querySelector("[data-crumb='ALL']")?.addEventListener("click", () => {
      activeTopicSpec = "ALL";
      activeTopicSub = "ALL";
      topicPage = 1;
      renderTopicTaxonomy();
      renderTopicGrid();
    });
    $("topicBreadcrumb").querySelector("[data-crumb-spec]")?.addEventListener("click", () => {
      activeTopicSub = "ALL";
      topicPage = 1;
      renderTopicTaxonomy();
      renderTopicGrid();
    });

    // Level 1: Specialty cards grid (collapse when searching inside a specific specialty to keep mobile tidy)
    $("topicSpecGrid").innerHTML = TOPICS_META.specialties
      .map(
        (s) => `
      <button type="button" class="spec-card ${activeTopicSpec === s.slug ? "active" : ""}" data-tspec="${escapeHtml(s.slug)}">
        <div class="spec-card-zh">${escapeHtml(s.zh)}</div>
        <div class="spec-card-en">${escapeHtml(s.en)}</div>
        <div class="spec-card-count">${s.count} 篇專論 · ${s.subcategories.length} 次分類</div>
      </button>
    `
      )
      .join("");

    $("topicSpecGrid").querySelectorAll("[data-tspec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTopicSpec = btn.dataset.tspec;
        activeTopicSub = "ALL";
        topicPage = 1;
        renderTopicTaxonomy();
        renderTopicGrid();
        $("topicSubBar")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });

    // Level 2: Dynamic Subcategories strip for selected specialty
    if (specObj && specObj.subcategories.length) {
      $("topicSubBar").style.display = "flex";
      $("topicSubBar").innerHTML =
        `<strong style="font-size:12px;color:var(--primary-dark);margin-right:4px;">📂 次分類：</strong>` +
        `<button type="button" class="sub-chip ${activeTopicSub === "ALL" ? "active" : ""}" data-tsub="ALL">全部 (${specObj.count})</button>` +
        specObj.subcategories
          .map(
            (sc) =>
              `<button type="button" class="sub-chip ${activeTopicSub === sc.name ? "active" : ""}" data-tsub="${escapeHtml(sc.name)}">${escapeHtml(sc.zh || sc.name)} (${sc.count})</button>`
          )
          .join("");
      $("topicSubBar").querySelectorAll("[data-tsub]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeTopicSub = btn.dataset.tsub;
          topicPage = 1;
          renderTopicTaxonomy();
          renderTopicGrid();
        });
      });
    } else {
      $("topicSubBar").style.display = "none";
      $("topicSubBar").innerHTML = "";
    }
  }

  function renderTopicGrid() {
    const q = topicQuery.trim().toLowerCase();
    const specZhMap = {};
    if (TOPICS_META) TOPICS_META.specialties.forEach((s) => (specZhMap[s.slug] = s.zh));

    const filtered = TOPICS.filter((t) => {
      if (activeTopicSpec !== "ALL") {
        if (t.spec !== activeTopicSpec && !(t.all_specs || []).includes(activeTopicSpec)) return false;
      }
      if (activeTopicSub !== "ALL" && t.sub !== activeTopicSub) return false;
      if (q) {
        const hay = `${t.title} ${specZhMap[t.spec] || ""} ${t.spec} ${t.sub} ${t.sub_zh || ""} ${t.snip} ${t.snip_zh || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / TOPIC_PAGE_SIZE));
    if (topicPage > totalPages) topicPage = totalPages;
    const pageItems = filtered.slice((topicPage - 1) * TOPIC_PAGE_SIZE, topicPage * TOPIC_PAGE_SIZE);

    $("topicCountLabel").textContent = `符合 ${filtered.length.toLocaleString()} 篇成人疾病／症狀專論（第 ${topicPage} / ${totalPages} 頁）`;

    if (!pageItems.length) {
      $("topicListGrid").innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;padding:30px;color:var(--text-muted);">查無符合條件的成人疾病專論，請放寬關鍵字或切換專科。</div>`;
      $("topicPagination").innerHTML = "";
      return;
    }

    $("topicListGrid").innerHTML = pageItems
      .map(
        (t) => `
      <div class="drug-card" data-open-topic="${escapeHtml(t.id)}" data-topic-spec="${escapeHtml(t.spec)}">
        <div class="drug-card-head">
          <div class="drug-card-title">${escapeHtml(t.title)}</div>
          <span class="badge badge-ok">DynaMed</span>
        </div>
        <div class="drug-card-meta">
          <span class="badge badge-info">${escapeHtml(specZhMap[t.spec] || t.spec)}</span>
          ${t.sub_zh || (t.sub && t.sub !== "General") ? `<span class="badge badge-cat">${escapeHtml(t.sub_zh || t.sub)}</span>` : ""}
          <span class="badge badge-cat">${t.updated ? "Updated " + escapeHtml(t.updated) : "來源日期待核對"}</span>
          ${t.cross_age ? '<span class="badge badge-warning">跨年齡主題</span>' : ""}
        </div>
        <div class="drug-card-snip">${escapeHtml(displayLang === "en" ? t.snip : (t.snip_zh || t.snip))}</div>
        <div class="drug-card-foot">
          <span style="font-size:11.5px;color:var(--text-muted);">${[t.has_eval ? "Eval" : "", t.has_mgmt ? "Mgmt" : ""].filter(Boolean).join(" · ") || "Overview"}</span>
          <span style="color:var(--primary);font-weight:700;">開啟專論摘要 →</span>
        </div>
      </div>
    `
      )
      .join("");

    $("topicListGrid").querySelectorAll("[data-open-topic]").forEach((card) => {
      card.addEventListener("click", () => openTopicModalById(card.dataset.openTopic, card.dataset.topicSpec));
    });

    renderPagination("topicPagination", topicPage, totalPages, (p) => {
      topicPage = p;
      renderTopicGrid();
    });
  }

  async function openTopicModalById(topicId, specSlug) {
    lastFocusEl = document.activeElement;
    currentModalDrug = null;
    currentModalLab = null;
    currentModalTopic = null;
    $("detailModal").classList.add("open");
    $("detailModalTitle").textContent = "載入中...";
    $("detailModalSub").textContent = "";
    $("detailModalBody").innerHTML = '<div style="padding:32px;text-align:center;color:var(--text-muted);">⏳ 正在讀取成人疾病與症狀專論...</div>';
    $("btnModalCompare").style.display = "none";
    $("btnModalFav").style.display = "none";
    $("btnModalClose")?.focus();

    try {
      const idxEntry = TOPICS.find((x) => x.id === topicId);
      const sSlug = specSlug || (idxEntry && idxEntry.spec) || "primary_internal";
      const shard = await loadTopicShard(sSlug);
      const detail = shard[topicId];
      if (!detail || detail.id !== topicId) {
        $("detailModalTitle").textContent = "資料對應異常";
        $("detailModalBody").innerHTML = '<div class="note-box danger">資料對應異常，暫不顯示專論。</div>';
        return;
      }
      currentModalTopic = detail;
      renderTopicModalContent();
    } catch (err) {
      $("detailModalBody").innerHTML = `<div class="note-box danger">讀取失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  function openTopicModal(t) {
    if (!t) return;
    if (t.overview !== undefined) {
      lastFocusEl = document.activeElement;
      currentModalDrug = null;
      currentModalLab = null;
      currentModalTopic = t;
      $("detailModal").classList.add("open");
      $("btnModalCompare").style.display = "none";
      $("btnModalFav").style.display = "none";
      renderTopicModalContent();
      $("btnModalClose")?.focus();
    } else {
      openTopicModalById(t.id, t.spec);
    }
  }

  function renderTopicModalContent() {
    const t = currentModalTopic;
    if (!t) return;
    const specObj = TOPICS_META ? TOPICS_META.specialties.find((s) => s.slug === t.spec) : null;
    const specLbl = specObj ? `${specObj.zh} (${specObj.en})` : t.spec;
    const cleanSubZh = t.sub_zh || (specObj ? `${specObj.zh}・綜合專論` : "成人臨床專論");
    $("detailModalTitle").textContent = t.title;
    $("detailModalSub").textContent = `成人疾病與症狀專論 · ${specLbl} › ${cleanSubZh} · ${t.updated ? "Updated " + t.updated : "來源日期待核對"}`;

    // Find up to 8 mentioned adult formulary drugs for instant jump chips
    const topicTextAll = `${t.overview || ""} ${t.management || ""}`.toLowerCase();
    const jumpDrugs = [];
    for (const d of DRUG_INDEX) {
      if (jumpDrugs.length >= 8) break;
      const nm = d.name;
      if (nm.length < 6 || /[^A-Za-z\-]/.test(nm)) continue;
      if (topicTextAll.includes(nm.toLowerCase())) jumpDrugs.push(d);
    }

    let html = `
      <div class="meta-strip">
        <span><b>📚 專科：</b> <span class="badge badge-info">${escapeHtml(specLbl)}</span></span>
        <span><b>📂 次分類：</b> <span class="badge badge-cat">${escapeHtml(cleanSubZh)}</span></span>
        <button type="button" class="float-trigger-btn" id="btnTopicFloatExplain">🔍 點擊放大・超白話逐句詳解</button>
      </div>
      ${buildFiveStepSvg([
        { title: "1. 臨床定位", sub: cleanSubZh },
        { title: "2. 總覽與建議", sub: "確認核心定義" },
        { title: "3. 評估與診斷", sub: t.evaluation ? "檢驗與鑑別" : "臨床症狀評估" },
        { title: "4. 處置與用藥", sub: t.management ? "實證治療策略" : "依個別風險處置" },
      ])}
      ${jumpDrugs.length ? `<div class="drug-jump-strip"><b>💊 關聯成人藥典直達：</b>${jumpDrugs.map((d) => `<button type="button" class="drug-jump-chip" data-topic-jump-drug="${d.id}" data-topic-jump-shard="${d.shard || d.atc1}">${escapeHtml(d.name)}</button>`).join("")}</div>` : ""}
    `;
    if (t.table_quarantined) {
      html += `<div class="note-box danger" style="margin-top:0;margin-bottom:12px;"><strong>⚠️ 此專論含待核對之複雜表格，已暫停自動抽取避免錯位。</strong>請透過授權原檔查閱原始表格。</div>`;
    }
    if (t.overview) {
      html += `
        <div class="modal-section ok">
          <h3 class="modal-section-title">🎯 Overview &amp; Recommendations（總覽與建議）</h3>
          ${renderRichBulletCards(t.overview, displayLang, t.overview_zh)}
        </div>
      `;
    }
    if (t.evaluation) {
      html += `
        <div class="modal-section eval">
          <h3 class="modal-section-title">🔬 Evaluation &amp; Diagnosis（臨床評估與診斷）</h3>
          ${renderRichBulletCards(t.evaluation, displayLang, t.evaluation_zh)}
        </div>
      `;
    }
    if (t.management) {
      html += `
        <div class="modal-section adj">
          <h3 class="modal-section-title">💊 Management &amp; Treatment（處置與治療摘要）</h3>
          ${renderRichBulletCards(t.management, displayLang, t.management_zh)}
        </div>
      `;
    }
    html += `
      <div class="source-tag">
        <b>書目來源：</b>DynaMed · <code>${escapeHtml(t.file || t.filename || "")}</code>（PDF <code>layout</code> 座標模式擷取）${t.citation_meta ? `<br/>${escapeHtml(t.citation_meta)}` : ""}
      </div>
    `;
    $("detailModalBody").innerHTML = html;
    $("detailModalBody").querySelectorAll("[data-topic-jump-drug]").forEach((btn) => {
      btn.addEventListener("click", () => openDrugModal(btn.dataset.topicJumpDrug, btn.dataset.topicJumpShard));
    });
    $("btnTopicFloatExplain")?.addEventListener("click", () => {
      const items = [];
      if (t.overview) items.push({ lbl: "🎯 總覽與建議", en: t.overview, zh: t.overview_zh || "" });
      if (t.evaluation) items.push({ lbl: "🔬 臨床評估與診斷", en: trimCompleteSentence(t.evaluation, 600), zh: t.evaluation_zh || "" });
      if (t.management) items.push({ lbl: "💊 處置與治療摘要", en: trimCompleteSentence(t.management, 600), zh: t.management_zh || "" });
      openFloatExplain(`${t.title} 逐句詳解`, items);
    });
  }

  // --- Adult Clinical Calculators ---
  function renderAdultCalculators() {
    const m = calcAdultMetrics();
    const vancLoadLow = Math.round((m.w * 20) / 250) * 250;
    const vancLoadHigh = Math.min(3000, Math.round((m.w * 25) / 250) * 250);
    const vancMaint = Math.min(2000, Math.round((m.w * 15) / 250) * 250);
    const vancInt = pt.dialysis === "HD" ? "依透析後血中濃度補藥" : m.crcl >= 60 ? "Q8–12H" : m.crcl >= 30 ? "Q24H" : "Q48H 或單劑後測濃度";

    const agWt = m.w > m.ibw * 1.2 ? m.adjbw : m.w;
    const gentaExt = agWt * 5;
    const gentaHigh = agWt * 7;

    $("adultCalcGrid").innerHTML = `
      <div class="card">
        <h3 style="margin:0 0 10px;color:var(--primary-dark);">🧪 成人腎功能與體位計量總表（即時連動）</h3>
        <div class="table-wrap">
          <table class="cmp-table">
            <tbody>
              <tr><td class="row-lbl">Cockcroft-Gault CrCl</td><td><b>${fmt(m.crcl, 1)} mL/min</b> <small>(採用 ${m.cgWeightLbl})</small></td></tr>
              <tr><td class="row-lbl">CKD-EPI 2021 eGFR</td><td><b>${fmt(m.egfr, 1)} mL/min/1.73m²</b></td></tr>
              <tr><td class="row-lbl">理想體重 (IBW)</td><td><b>${fmt(m.ibw, 1)} kg</b></td></tr>
              <tr><td class="row-lbl">校正體重 (AdjBW)</td><td><b>${fmt(m.adjbw, 1)} kg</b> <small>(IBW + 0.4×(ABW−IBW))</small></td></tr>
              <tr><td class="row-lbl">BMI / BSA (Mosteller)</td><td><b>BMI ${fmt(m.bmi, 1)} kg/m²</b> ｜ <b>BSA ${fmt(m.bsa, 2)} m²</b></td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 10px;color:var(--primary-dark);">💉 成人高警訊抗菌藥體重估算（Vancomycin / AG）</h3>
        <div class="table-wrap">
          <table class="cmp-table">
            <tbody>
              <tr><td class="row-lbl">Vancomycin 負荷劑量<br/><small>(20–25 mg/kg ABW)</small></td><td><span class="dose-chip">${vancLoadLow}–${vancLoadHigh} mg IV × 1</span> <small>(單次上限 3,000 mg)</small></td></tr>
              <tr><td class="row-lbl">Vancomycin 維持估算<br/><small>(15 mg/kg ABW)</small></td><td><span class="dose-chip">${vancMaint} mg IV ${vancInt}</span> <small>(目標 AUC/MIC 400–600)</small></td></tr>
              <tr><td class="row-lbl">Gentamicin / Tobramycin<br/><small>(5–7 mg/kg ${m.w > m.ibw * 1.2 ? "AdjBW" : "ABW"})</small></td><td><span class="dose-chip">${fmt(gentaExt, 0)}–${fmt(gentaHigh, 0)} mg IV</span> <small>(延長間隔法，依腎功能拉長間距)</small></td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 10px;color:var(--primary-dark);">⚖️ 成人類固醇等效劑量速查表</h3>
        <div class="table-wrap">
          <table class="cmp-table">
            <thead><tr><th>藥物</th><th>等效抗發炎劑量</th><th>礦物皮質素活性</th><th>半衰期</th></tr></thead>
            <tbody>
              <tr><td><b>Hydrocortisone</b></td><td><span class="dose-chip">20 mg</span></td><td>1 (強)</td><td>8–12 hr</td></tr>
              <tr><td><b>Prednisone / Prednisolone</b></td><td><span class="dose-chip">5 mg</span></td><td>0.8</td><td>12–36 hr</td></tr>
              <tr><td><b>Methylprednisolone</b></td><td><span class="dose-chip">4 mg</span></td><td>0.5</td><td>12–36 hr</td></tr>
              <tr><td><b>Dexamethasone</b></td><td><span class="dose-chip">0.75 mg</span></td><td>0 (無)</td><td>36–72 hr</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 10px;color:var(--primary-dark);">🔬 校正血鈣與 Phenytoin 校正濃度</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
          <label style="font-size:12.5px;font-weight:700;">Albumin (g/dL) <input id="calcAlb" class="param-input" type="number" step="0.1" value="2.8" /></label>
          <label style="font-size:12.5px;font-weight:700;">總 Ca (mg/dL) <input id="calcCa" class="param-input" type="number" step="0.1" value="8.0" /></label>
          <label style="font-size:12.5px;font-weight:700;">Phenytoin (mcg/mL) <input id="calcPht" class="param-input" type="number" step="0.5" value="10" /></label>
        </div>
        <div id="calcCorrOut" class="note-box info"></div>
      </div>
    `;

    const updateCorr = () => {
      const alb = Math.max(0.5, Number($("calcAlb").value) || 2.8);
      const ca = Number($("calcCa").value) || 8.0;
      const pht = Number($("calcPht").value) || 10;
      const corrCa = ca + 0.8 * (4.0 - alb);
      const factor = m.crcl < 10 || pt.dialysis !== "none" ? 0.1 : 0.2;
      const corrPht = pht / (factor * alb + 0.1);
      $("calcCorrOut").innerHTML = `
        <b>校正血鈣 (Corrected Ca)：</b> <span class="dose-chip">${fmt(corrCa, 2)} mg/dL</span><br/>
        <b>Winter-Tozer 校正 Phenytoin：</b> <span class="dose-chip">${fmt(corrPht, 1)} mcg/mL</span>
        <small>(係數 ${factor}${factor === 0.1 ? "，重度腎衰/透析" : "，一般成人"}；治療窗 10–20 mcg/mL)</small>
      `;
    };
    ["calcAlb", "calcCa", "calcPht"].forEach((id) => $(id).addEventListener("input", updateCorr));
    updateCorr();
  }

  // --- Global Instant Search Dropdown ---
  function initGlobalSearch() {
    const inp = $("globalSearch");
    const clr = $("searchClear");
    const dd = $("searchDropdown");

    inp.addEventListener("input", () => {
      const q = inp.value.trim().toLowerCase();
      clr.style.display = q ? "block" : "none";
      if (q.length < 1) {
        dd.style.display = "none";
        return;
      }

      const drugHits = DRUG_INDEX.filter((d) =>
        `${d.name} ${(d.aliases || []).join(" ")} ${d.brands} ${d.atc.join(" ")} ${d.cls} ${d.cls_zh || ""} ${d.snip_zh || ""}`.toLowerCase().includes(q)
      ).slice(0, 7);

      const labHits = LABS_INDEX.filter((l) =>
        `${l.title} ${l.title_zh || ""} ${l.panel_zh} ${l.panel_en} ${(l.keywords || []).join(" ")}`.toLowerCase().includes(q)
      ).slice(0, 5);

      const topicHits = TOPICS.filter((t) =>
        `${t.title} ${t.spec} ${t.sub} ${t.sub_zh || ""} ${t.snip_zh || ""}`.toLowerCase().includes(q)
      ).slice(0, 6);

      if (!drugHits.length && !labHits.length && !topicHits.length) {
        dd.innerHTML = '<div style="padding:14px;color:var(--text-muted);font-size:13px;">查無符合結果</div>';
        dd.style.display = "block";
        return;
      }

      let html = "";
      if (drugHits.length) {
        html += '<div class="sr-group-title">📖 成人藥典專論</div>';
        html += drugHits
          .map(
            (d) => `
          <div class="sr-item" data-sr-drug="${d.id}" data-sr-shard="${d.shard || d.atc1}">
            <div>
              <div class="sr-item-title">${escapeHtml(d.name)}</div>
              <div class="sr-item-sub">${escapeHtml(d.atc.join(", "))} ${d.cls ? "· " + escapeHtml(d.cls) : ""}</div>
            </div>
            <div>${d.sources.map(sourceBadgeHtml).join(" ")}</div>
          </div>
        `
          )
          .join("");
      }
      if (labHits.length) {
        html += '<div class="sr-group-title">🔬 檢驗數值判讀個論 (UpToDate)</div>';
        html += labHits
          .map(
            (l) => `
          <div class="sr-item" data-sr-lab="${escapeHtml(l.id)}" data-sr-lpanel="${escapeHtml(l.panel)}">
            <div>
              <div class="sr-item-title">${escapeHtml(l.title)}</div>
              <div class="sr-item-sub">${escapeHtml(l.panel_zh)} · ${escapeHtml(l.panel_en)}</div>
            </div>
            <span class="badge badge-info">Lab</span>
          </div>
        `
          )
          .join("");
      }
      if (topicHits.length) {
        html += '<div class="sr-group-title">📚 成人疾病與症狀專論 (DynaMed)</div>';
        html += topicHits
          .map(
            (t) => `
          <div class="sr-item" data-sr-topic="${escapeHtml(t.id)}" data-sr-tspec="${escapeHtml(t.spec)}">
            <div>
              <div class="sr-item-title">${escapeHtml(t.title)}</div>
              <div class="sr-item-sub">${escapeHtml(t.sub || t.spec)} ${t.updated ? "· Updated " + escapeHtml(t.updated) : ""}</div>
            </div>
            <span class="badge badge-ok">Topic</span>
          </div>
        `
          )
          .join("");
      }

      dd.innerHTML = html;
      dd.style.display = "block";

      dd.querySelectorAll("[data-sr-drug]").forEach((el) => {
        el.addEventListener("click", () => {
          dd.style.display = "none";
          openDrugModal(el.dataset.srDrug, el.dataset.srShard);
        });
      });
      dd.querySelectorAll("[data-sr-lab]").forEach((el) => {
        el.addEventListener("click", () => {
          dd.style.display = "none";
          openLabModal(el.dataset.srLab, el.dataset.srLpanel);
        });
      });
      dd.querySelectorAll("[data-sr-topic]").forEach((el) => {
        el.addEventListener("click", () => {
          dd.style.display = "none";
          openTopicModalById(el.dataset.srTopic, el.dataset.srTspec);
        });
      });
    });

    clr.addEventListener("click", () => {
      inp.value = "";
      clr.style.display = "none";
      dd.style.display = "none";
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-wrap")) dd.style.display = "none";
    });
  }

  function setDisplayLang(lang) {
    displayLang = lang;
    try { localStorage.setItem("cpa_formulary_lang", lang); } catch (_) {}
    document.querySelectorAll("#topLangGroup [data-tlang]").forEach((b) => b.classList.toggle("active", b.dataset.tlang === lang));
    document.querySelectorAll("#modalLangGroup [data-mlang]").forEach((b) => b.classList.toggle("active", b.dataset.mlang === lang));
    document.querySelectorAll("#cmpLangGroup [data-lang]").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
    if (currentModalDrug) renderDrugModal();
    else if (currentModalLab) renderLabModalContent();
    else if (currentModalTopic) renderTopicModalContent();
    if (DRUG_INDEX.length) renderDrugGrid();
    if (LABS_INDEX.length) renderLabGrid();
    if (TOPICS.length) renderTopicGrid();
    renderCompareTab();
  }

  const VALID_TABS = new Set(["formulary", "rxcheck", "labs", "topics", "compare", "calc"]);
  function switchTab(tabName, pushUrl = true) {
    const safeTab = VALID_TABS.has(tabName) ? tabName : "formulary";
    document.querySelectorAll(".nav-tab").forEach((b) => {
      const act = b.dataset.tab === safeTab;
      b.classList.toggle("active", act);
      b.setAttribute("aria-selected", act ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${safeTab}`));
    // Hide floating compare tray when already on Compare tab so it never covers the table!
    const tray = $("compareTray");
    if (tray) tray.style.display = safeTab === "compare" ? "none" : "";
    if (pushUrl) {
      const u = new URL(location.href);
      u.searchParams.set("tab", safeTab);
      history.pushState({ tab: safeTab }, "", u.toString());
    }
  }
  window.addEventListener("popstate", () => {
    const p = new URLSearchParams(location.search).get("tab") || "formulary";
    switchTab(p, false);
  });

  function syncPatientFromExternal(obj) {
    if (obj.age) { pt.age = obj.age; $("ptAge").value = obj.age; }
    if (obj.sex) { pt.sex = obj.sex; $("ptSex").value = obj.sex; }
    if (obj.weight) { pt.weight = obj.weight; $("ptWeight").value = obj.weight; }
    if (obj.height) { pt.height = obj.height; $("ptHeight").value = obj.height; }
    if (obj.scr) { pt.scr = obj.scr; $("ptScr").value = obj.scr; }
    if (obj.liver) { pt.liver = obj.liver; $("ptLiver").value = obj.liver; }
    if (obj.dialysis) { pt.dialysis = obj.dialysis; $("ptDialysis").value = obj.dialysis; }
    if (typeof obj.preg === "boolean") { pt.preg = obj.preg; $("ptPreg").checked = obj.preg; }
    renderPatientBar();
  }

  function initEvents() {
    $("navTabs").querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    const bindPt = (id, key, isBool = false) => {
      const handler = () => {
        pt[key] = isBool ? $(id).checked : $(id).value;
        renderPatientBar();
      };
      $(id).addEventListener("input", handler);
      $(id).addEventListener("change", handler);
    };
    bindPt("ptAge", "age");
    bindPt("ptSex", "sex");
    bindPt("ptWeight", "weight");
    bindPt("ptHeight", "height");
    bindPt("ptScr", "scr");
    bindPt("ptLiver", "liver");
    bindPt("ptDialysis", "dialysis");
    bindPt("ptPreg", "preg", true);

    $("flagFilterBar").querySelectorAll("[data-flag]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const f = btn.dataset.flag;
        if (activeFlags.has(f)) {
          activeFlags.delete(f);
          btn.classList.remove("active");
        } else {
          activeFlags.add(f);
          btn.classList.add("active");
        }
        drugPage = 1;
        renderDrugGrid();
      });
    });

    let tmr = null;
    $("drugLocalFilter").addEventListener("input", (e) => {
      clearTimeout(tmr);
      tmr = setTimeout(() => {
        drugQuery = e.target.value;
        drugPage = 1;
        renderDrugGrid();
      }, 140);
    });
    $("routeFilter").addEventListener("change", (e) => {
      activeRoute = e.target.value;
      drugPage = 1;
      renderDrugGrid();
    });
    $("drugSortGroup").querySelectorAll("[data-sort]").forEach((btn) => {
      btn.addEventListener("click", () => {
        drugSort = btn.dataset.sort;
        $("drugSortGroup").querySelectorAll("[data-sort]").forEach((x) => x.classList.toggle("active", x === btn));
        drugPage = 1;
        renderDrugGrid();
      });
    });

    $("btnClearAtc").addEventListener("click", clearAtcLookup);
    $("btnAtcExpand3").addEventListener("click", () => {
      if (activeAtcPrefix && activeAtcPrefix.length >= 4) {
        const p3 = activeAtcPrefix.slice(0, 4);
        triggerAtcLookup(p3, (META && META.atc_labels && META.atc_labels[p3]) || p3);
      }
    });
    $("btnAtcCompareTop3").addEventListener("click", () => {
      const top3 = getFilteredDrugs().slice(0, 3);
      if (!top3.length) return;
      if (compareList.length > 0 && !confirm(`目前比較清單已有 ${compareList.length} 藥，確定覆蓋為目前同類前 ${top3.length} 藥嗎？`)) return;
      compareList = top3.map((d) => ({ id: d.id, atc1: d.shard || d.atc1, name: d.name }));
      savePersist();
      updateFavAndCompareBadges();
      renderDrugGrid();
      renderCompareTab();
      switchTab("compare");
    });

    $("btnFavToggle").addEventListener("click", () => {
      switchTab("formulary");
      const favBtn = $("flagFilterBar").querySelector('[data-flag="fav"]');
      if (activeFlags.has("fav")) {
        activeFlags.delete("fav");
        favBtn.classList.remove("active");
      } else {
        activeFlags.add("fav");
        favBtn.classList.add("active");
      }
      drugPage = 1;
      renderDrugGrid();
    });

    $("btnOpenCompareTab").addEventListener("click", () => switchTab("compare"));
    $("btnClearCompare").addEventListener("click", () => {
      compareList = [];
      savePersist();
      updateFavAndCompareBadges();
      renderDrugGrid();
      renderCompareTab();
    });

    let tmrLab = null;
    $("labLocalFilter")?.addEventListener("input", (e) => {
      clearTimeout(tmrLab);
      tmrLab = setTimeout(() => {
        labQuery = e.target.value;
        labPage = 1;
        renderLabGrid();
      }, 140);
    });

    let tmr2 = null;
    $("topicLocalFilter").addEventListener("input", (e) => {
      clearTimeout(tmr2);
      tmr2 = setTimeout(() => {
        topicQuery = e.target.value;
        topicPage = 1;
        renderTopicGrid();
      }, 140);
    });

    document.querySelectorAll("#topLangGroup [data-tlang]").forEach((btn) => {
      btn.addEventListener("click", () => setDisplayLang(btn.dataset.tlang));
    });
    document.querySelectorAll("#modalLangGroup [data-mlang]").forEach((btn) => {
      btn.addEventListener("click", () => setDisplayLang(btn.dataset.mlang));
    });
    document.querySelectorAll("#cmpLangGroup [data-lang]").forEach((btn) => {
      btn.addEventListener("click", () => setDisplayLang(btn.dataset.lang));
    });
    setDisplayLang(displayLang);

    $("btnCpaFloatClose")?.addEventListener("click", closeFloatExplain);
    $("cpa-float-backdrop")?.addEventListener("click", (e) => {
      if (e.target === $("cpa-float-backdrop")) closeFloatExplain();
    });
    $("cpa-float-card")?.addEventListener("mouseleave", () => {
      if (window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
        closeFloatExplain();
      }
    });

    $("btnModalClose").addEventListener("click", closeDetailModal);
    $("detailModal").addEventListener("click", (e) => {
      if (e.target === $("detailModal")) closeDetailModal();
    });
    $("btnRawPdfClose")?.addEventListener("click", () => $("rawPdfModal").classList.remove("open"));
    $("rawPdfModal")?.addEventListener("click", (e) => {
      if (e.target === $("rawPdfModal")) $("rawPdfModal").classList.remove("open");
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if ($("cpa-float-backdrop")?.classList.contains("open")) closeFloatExplain();
        else if ($("rawPdfModal").classList.contains("open")) $("rawPdfModal").classList.remove("open");
        else closeDetailModal();
      }
    });
    $("btnModalFav").addEventListener("click", () => {
      if (currentModalDrug) toggleFavorite(currentModalDrug.id);
    });
    $("btnModalCompare").addEventListener("click", () => {
      if (currentModalDrug) toggleCompare(currentModalDrug.id, currentModalDrug.shard || currentModalDrug.atc1, currentModalDrug.name);
    });
  }

  // Expose clean API for Rx & Lab Clinical Reviewer (rx_reviewer.js)
  window.ADULT_FORMULARY_API = {
    getIndex: () => DRUG_INDEX,
    getMeta: () => META,
    getTopics: () => TOPICS,
    getTopicsMeta: () => TOPICS_META,
    getLabs: () => LABS_INDEX,
    getDrugDetail,
    calcAdultMetrics,
    matchAdjRowToPatient,
    syncPatient: syncPatientFromExternal,
    openDrugModal,
    openTopicModal,
    openLabModal,
    highlightClinicalText,
    getLocalizedRaw,
    translateBatchToZh,
    trimCompleteSentence,
    toTraditionalZh,
    switchTab,
  };

  initTheme();
  initGlobalSearch();
  initEvents();
  renderPatientBar();
  initData();
})();
