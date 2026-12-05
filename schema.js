// 分類結構（只有結構，沒有任何個人資料）
// 每個 section 底下有若干 kind（子分類）。kind 的 flags 是新增時的預設旗標。
// 匯出：FLAG_DEFS, SECTIONS, findSection(id), findKind(secId, kindId)
export const FLAG_DEFS = {
  unsure:  { icon: '❓', label: '待確認' },
  private: { icon: '🔒', label: '私密' },
  danger:  { icon: '⚠️', label: '地雷' },
  allergy: { icon: '🚨', label: '過敏' },
};

export const SECTIONS = [
  { id: 'topic',   icon: '💬', label: '話題', kinds: [
      { id: 'interest', label: '感興趣' },
      { id: 'talked',   label: '聊過的事' },
  ]},
  { id: 'food',    icon: '🍜', label: '食物', kinds: [
      { id: 'like',    label: '愛吃' },
      { id: 'dislike', label: '不愛吃' },
      { id: 'allergy', label: '過敏', flags: ['allergy'] },
      { id: 'drink',   label: '飲料' },
      { id: 'place',   label: '常去店家' },
  ]},
  { id: 'mine',    icon: '⚠️', label: '地雷', kinds: [
      { id: 'never',   label: '絕對不要', flags: ['danger'] },
      { id: 'topicno', label: '雷話題',   flags: ['danger'] },
  ]},
  { id: 'hobby',   icon: '🎮', label: '興趣', kinds: [
      { id: 'media',   label: '影劇小說' },
      { id: 'nomedia', label: '不看的類型' },
      { id: 'sport',   label: '運動' },
      { id: 'collect', label: '收藏' },
      { id: 'cook',    label: '做菜' },
      { id: 'nature',  label: '自然' },
      { id: 'travel',  label: '旅遊' },
      { id: 'otherhobby', label: '其他' },
  ]},
  { id: 'value',   icon: '💛', label: '在乎', kinds: [
      { id: 'care',    label: '重視的事' },
      { id: 'space',   label: '獨處空間' },
      { id: 'report',  label: '報備' },
      { id: 'goout',   label: '出門意願' },
      { id: 'othervalue', label: '其他' },
  ]},
  { id: 'person',  icon: '🌤', label: '個性', kinds: [
      { id: 'mood',    label: '情緒' },
      { id: 'escalate',label: '不爽升級', ordered: true },   // 有順序的階段序列，可上下移動
      { id: 'safe',    label: '安全感' },
      { id: 'admire',  label: '欣賞我的' },
  ]},
  { id: 'basic',   icon: '👤', label: '基本', kinds: [
      { id: 'zodiac',  label: '星座' },
      { id: 'origin',  label: '出生成長地' },
      { id: 'family',  label: '家人' },
      { id: 'parents', label: '父母' },
      { id: 'edu',     label: '學歷' },
  ]},
  { id: 'work',    icon: '💼', label: '工作', timeline: true, kinds: [
      { id: 'job',     label: '經歷', timeline: true },   // text=公司·職位，when=期間，detail=離職原因/感受
      { id: 'proud',   label: '成就感' },
      { id: 'status',  label: '現況' },
  ]},
  { id: 'social',  icon: '👥', label: '人際', kinds: [
      { id: 'friend',  label: '對方的朋友' },              // text=名字/關係，detail=近況
      { id: 'freq',    label: '聯絡頻率' },
  ]},
  { id: 'love',    icon: '💞', label: '感情', defaultFlags: ['private'], kinds: [
      { id: 'past',    label: '過去關係' },
      { id: 'view',    label: '感情觀' },
      { id: 'miles',   label: '我們的里程碑', timeline: true },
  ]},
  { id: 'life',    icon: '🏠', label: '生活', kinds: [
      { id: 'routine', label: '作息' },
      { id: 'clean',   label: '清潔' },
      { id: 'habit',   label: '小習慣' },
      { id: 'body',    label: '身體' },
      { id: 'weak',    label: '不擅長' },
  ]},
  { id: 'money',   icon: '💰', label: '財務大事', kinds: [
      { id: 'finance', label: '財務分攤' },
      { id: 'pet',     label: '寵物' },
      { id: 'big',     label: '大事' },
  ]},
  { id: 'intimate',icon: '🔒', label: '私密', defaultFlags: ['private'], kinds: [
      { id: 'intimate', label: '私密' },
  ]},
  { id: 'chat',    icon: '💭', label: '對話', kinds: [
      { id: 'quote',   label: '原文' },                    // text=貼上的原文(可多行)，when=日期
      { id: 'promise', label: '約定' },
      { id: 'sweet',   label: '甜蜜' },
      { id: 'fight',   label: '爭執' },
  ]},
];

export const findSection = id => SECTIONS.find(s => s.id === id);
export const findKind = (secId, kindId) => (findSection(secId)?.kinds || []).find(k => k.id === kindId);
