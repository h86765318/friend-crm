// 分類結構 v3（通用：同事、朋友、伴侶都適用；只有結構，沒有任何個人資料）
// 每個 section 底下有若干 kind（子分類）。kind.flags 是新增時的預設旗標；section.defaultFlags 套用於整個 section。
// 匯出：FLAG_DEFS, SECTIONS, findSection(id), findKind(secId, kindId)
export const FLAG_DEFS = {
  unsure:  { icon: '❓', label: '待確認' },
  private: { icon: '🔒', label: '私密' },
  danger:  { icon: '⚠️', label: '地雷' },
  allergy: { icon: '🚨', label: '過敏' },
};

export const SECTIONS = [
  { id: 'food',    icon: '🍜', label: '食物', kinds: [
      { id: 'like',    label: '愛吃' },
      { id: 'dislike', label: '不愛吃' },
      { id: 'allergy', label: '過敏忌口', flags: ['allergy'] },
      { id: 'drink',   label: '飲料' },
      { id: 'place',   label: '常去店' },
  ]},
  { id: 'hobby',   icon: '🎮', label: '興趣', kinds: [
      { id: 'topic',   label: '話題' },            // 感興趣的話題
      { id: 'media',   label: '影劇書' },
      { id: 'nomedia', label: '不看' },
      { id: 'play',    label: '嗜好' },            // 運動、收藏、做菜…
      { id: 'travel',  label: '旅遊' },
  ]},
  { id: 'value',   icon: '💛', label: '在乎', kinds: [
      { id: 'care',    label: '重視' },
      { id: 'never',   label: '地雷', flags: ['danger'] },
      { id: 'space',   label: '界線' },            // 獨處、報備、出門意願
  ]},
  { id: 'person',  icon: '🌤', label: '個性', kinds: [
      { id: 'mood',    label: '個性' },
      { id: 'how',     label: '相處' },
      { id: 'safe',    label: '安全感' },
      { id: 'admire',  label: '欣賞' },
      { id: 'habit',   label: '習慣' },            // 作息、清潔、小習慣
      { id: 'body',    label: '身體' },
      { id: 'weak',    label: '不擅長' },
      { id: 'escalate',label: '不爽升級', ordered: true },   // 選用：有順序的階段序列，可上下移動
  ]},
  { id: 'basic',   icon: '👤', label: '背景', kinds: [
      { id: 'basic',   label: '基本' },            // 星座、出生成長地…
      { id: 'family',  label: '家人' },
      { id: 'edu',     label: '學歷' },
      { id: 'job',     label: '經歷', timeline: true },   // text=公司·職位，when=期間，detail=離職原因/感受
      { id: 'work',    label: '工作觀' },           // 成就感、現況
      { id: 'big',     label: '大事' },             // 財務、寵物、重大事件
  ]},
  { id: 'social',  icon: '👥', label: '人際', kinds: [
      { id: 'friend',  label: '朋友' },            // text=名字/關係，detail=近況
      { id: 'freq',    label: '聯絡' },
      { id: 'opinion', label: '看法' },            // 對人／對我的看法
      { id: 'past',    label: '感情史', flags: ['private'] },
      { id: 'view',    label: '感情觀', flags: ['private'] },
      { id: 'miles',   label: '里程碑', timeline: true, flags: ['private'] },
  ]},
  { id: 'chat',    icon: '💭', label: '聊過', kinds: [
      { id: 'talked',  label: '聊過的事' },
      { id: 'quote',   label: '原文' },             // text=貼上的原文(可多行)，when=日期
      { id: 'promise', label: '約定' },
      { id: 'sweet',   label: '甜蜜' },
      { id: 'fight',   label: '爭執' },
  ]},
  { id: 'intimate',icon: '🔒', label: '私密', defaultFlags: ['private'], kinds: [
      { id: 'intimate', label: '私密' },
  ]},
];

export const findSection = id => SECTIONS.find(s => s.id === id);
export const findKind = (secId, kindId) => (findSection(secId)?.kinds || []).find(k => k.id === kindId);
