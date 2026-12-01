const QUESTS = [
  {
    id: 'quest_01',
    name: '雑魚軍団を突破せよ',
    description: 'モブキャラ4体が立ちはだかる。蹴散らせ！',
    difficulty: 1,
    player: { life: 2000, mana: 5 },
    cpu: {
      life: 300, mana: 5,
      field: ['kaera', 'jk_a', 'mamachari', 'kyamakiri']
    }
  },
  {
    id: 'quest_04',
    name: '戦闘用外部ユニット スマッシャー',
    description: 'スマッシャーを装備したアンドロイド ユリが立ちはだかる。突破せよ！',
    difficulty: 2,
    player: { life: 1500, mana: 3 },
    cpu: {
      life: 1000, mana: 3,
      field: [{ id: 'yuri', enchantments: ['smasher'] }]
    }
  },
  {
    id: 'quest_02',
    name: '魔王マオリアを討伐せよ',
    description: '寄生体に蝕まれた魔王が立ちはだかる。倒せるか？',
    difficulty: 3,
    player: { life: 1000, mana: 5 },
    cpu: {
      life: 1000, mana: 5,
      field: [{ id: 'maoria', enchantments: ['parasite'] }]
    }
  },
  {
    id: 'quest_03',
    name: 'モルティス軍団を潜り抜けろ',
    description: 'イズナ・マオリア・レイチェンが待ち構える。突破口を見つけろ！',
    difficulty: 3,
    player: { life: 2000, mana: 5 },
    cpu: {
      life: 1000, mana: 5,
      field: ['izuna', 'maoria', 'reichen']
    }
  },
  {
    id: 'quest_06',
    name: '死神の鎌',
    description: 'アルミホイルで守られた死神少女3体が待ち受ける。突破口はあるか？',
    difficulty: 5,
    firstPlayer: 0,
    player: { life: 1000, mana: 3 },
    cpu: {
      life: 3000, mana: 3,
      field: [
        { id: 'shinigami', enchantments: ['alminium'] },
        { id: 'shinigami', enchantments: ['alminium'] },
        { id: 'shinigami', enchantments: ['alminium'] }
      ]
    }
  },
  {
    id: 'quest_07',
    name: '破られた同名制限',
    description: 'アーク2体・ミリア2体が同時に立ちはだかる。同名制限を超えた軍勢を打ち破れ！',
    difficulty: 5,
    firstPlayer: 0,
    player: { life: 3000, mana: 3 },
    cpu: {
      life: 2000, mana: 3,
      field: ['ark', 'ark', 'milia', 'milia']
    }
  },
  {
    id: 'quest_05',
    name: '最強の勇者パーティ',
    description: '勇者トモ・魔法使いイズナ・僧侶ミーコの最強パーティに挑め！',
    difficulty: 4,
    firstPlayer: 0,
    player: { life: 2000, mana: 3 },
    cpu: {
      life: 2000, mana: 3,
      field: ['izuna', 'tomo', 'miiko']
    }
  },
  {
    // 新カード3枚の入手クエスト。hand は初期手札の指定、handFill はその後に山札から引いてこの枚数にする指定
    // (handFill が無い既存の挙動=指定した枚数だけ、は変えていない)。reward はサーバー(GameRoom)がクリア時に付与する
    id: 'quest_08',
    name: '大食冠ゼラチネを撃破せよ',
    description: '分裂と捕食をくり返すゼラチネと、店主リードが待ち受ける。主人公は「ダイスケ」に変えられる！',
    difficulty: 3,
    player: { life: 1000, mana: 6 },
    cpu: {
      life: 1000, mana: 6,
      field: ['zeratine', 'lead'],
      hand: ['zeratine', 'lead', 'daisuke_dare', 'daisuke_dare'],
      handFill: 7
    },
    reward: { unlockCards: ['zeratine', 'lead', 'daisuke_dare'] }
  },
  {
    // かわうそ3枚の入手クエスト(2026-11)。release は公開グループ: kawauso のスイッチが開くまで、このクエストも見せない・始めさせない
    id: 'quest_09',
    name: 'かわうそ本当にかわいそ',
    description: 'かわうそ3体が待ち受ける。増え続けるかわうそが、すべてあなたへのダメージに変わる！',
    difficulty: 3,
    release: 'kawauso',
    player: { life: 1000, mana: 5 },
    cpu: {
      life: 1000, mana: 8,
      field: ['kawauso', 'kawauso', 'kawauso'],
      hand: ['kawauso_kawaiso', 'kawauso_kawaiso', 'kawauso_kawaiso', 'kawauso_kawauso', 'kawauso_kawauso', 'kawauso_kawauso', 'kawauso_kawauso']
    },
    reward: { unlockCards: ['kawauso', 'kawauso_kawauso', 'kawauso_kawaiso'] }
  },
  {
    // 十三魔王6枚の入手クエスト(2026-11-19 ケーさん決定: 新カードはクエスト報酬にする)。release: maou13 のスイッチが開くまで見せない・始めさせない。
    // 6枚ぜんぶを相手が使ってくる(場にジョー・船・メンヘラ・ヤンデレ、手札にオリオン、山札の底に聖剣。CPUは自分の番に サメ → オリオン → 聖剣 の順で動く。
    // 2026-11-20 ケーさんの指定)。盤面の数字はサーバーだけで変えられるが、
    // 名前・説明・報酬の文はアプリ(client.js の QUESTS)に同梱なので、変えるならストア版の作り直しになる
    id: 'quest_10',
    name: '愛が重すぎる海賊船',
    description: 'サメ魔物を呼び続けるキャプテン・ジョーと、身代わりになるブラックヴォルテックス号が待ち受ける。メンヘラ・ヤンデレ・勇者オリオンも敵に回る！',
    difficulty: 4,
    release: 'maou13',
    player: { life: 1000, mana: 7 },
    cpu: {
      life: 1000, mana: 6,
      field: ['captain_joe', 'black_vortex', 'menhera', 'yandere'],
      hand: ['orion'],
      handFill: 4,
      deckAdd: ['holy_sword']
    },
    reward: { unlockCards: ['orion', 'holy_sword', 'captain_joe', 'black_vortex', 'menhera', 'yandere'] }
  },
  {
    // ステイル・アトリアの入手クエスト(2026-12)。release: ousatsu のスイッチが開くまで見せない・始めさせない。
    // 場はステイルとアトリアだけ(エンチャントなし)。手札に聖剣・ミーコ・レイチェン・健康的な生活を必ず持ち、CPUはエンチャントを真っ先にステイルへ付ける(2026-12-01 オーナー指定)。盤面の数字はサーバーだけで変えられるが、
    // 名前・説明(カッコ内の数字を含む)・報酬の文はアプリ(client.js の QUESTS)に同梱
    id: 'quest_11',
    name: '傷つくあなたが好き',
    description: '勇者ステイルが、アトリアの力で何度でも立ち上がる。傷つくほどにアトリアは強くなる！',
    difficulty: 4,
    release: 'ousatsu',
    player: { life: 1000, mana: 4 },
    cpu: {
      life: 1000, mana: 4,
      field: ['steil', 'atria'],
      hand: ['holy_sword', 'miiko', 'reichen', 'healthy_sleep'],
      handFill: 7
    },
    reward: { unlockCards: ['steil', 'atria', 'membership'] }
  }
];

const BOSS_RUSH_COURSES = [
  {
    id: 'boss_normal',
    name: 'ノーマル',
    difficulty: 2,
    description: '3連戦を勝ち抜け！',
    stages: [
      { name: 'ROUND 1 — 最強賢者と盗賊', cpu: { life: 500, mana: 5, field: ['reichen', 'sagi'] } },
      { name: 'ROUND 2 — 死神とアンドロイド', cpu: { life: 1000, mana: 7, field: ['shinigami', { id: 'yuri', enchantments: ['smasher'] }] } },
      { name: 'ROUND 3 — 魔王と勇者', cpu: { life: 1000, mana: 10, field: ['ark', 'milia'] } }
    ]
  },
  {
    id: 'boss_hard',
    name: 'ハード',
    difficulty: 3,
    description: '強敵3連戦を勝ち抜け！',
    stages: [
      { name: 'ROUND 1 — 暗殺者とドラゴン', cpu: { life: 1000, mana: 5, field: ['azusa', 'asaki', 'lucia'] } },
      { name: 'ROUND 2 — 勇者の血族', cpu: { life: 1000, mana: 7, field: ['daria', 'ark', 'milia'] } },
      { name: 'ROUND 3 — 最強勇者パーティ', cpu: { life: 1000, mana: 10, field: ['maoria', 'tomo', 'izuna', 'miiko'] } }
    ]
  }
];

const PUZZLES = [
  {
    id: 'puzzle_01',
    name: 'はじめての詰め',
    description: 'このターンで相手のLPを0にせよ！',
    player: {
      life: 500, mana: 3,
      field: ['iron_boss', 'kaera'],
      hand: ['super_chat'],
      manaCards: 3
    },
    cpu: {
      life: 200, mana: 0,
      field: ['mamachari']
    },
    turnLimit: 1
  },
  {
    id: 'puzzle_02',
    name: '飛行の抜け道',
    description: 'ブロッカーの壁を飛行で突破せよ！',
    player: {
      life: 300, mana: 5,
      field: [{ id: 'lucia', enchantments: [] }],
      hand: ['rena'],
      manaCards: 5
    },
    cpu: {
      life: 400, mana: 0,
      field: ['iron_boss', 'iron_boss', 'daria']
    },
    turnLimit: 1
  },
  {
    id: 'puzzle_03',
    name: '魔王の血族',
    description: '寄生体に蝕まれた盤面を打ち破れ！',
    player: {
      life: 400, mana: 15,
      field: ['ark', 'jun'],
      hand: ['kikaku_botsu', 'jun'],
      manaCards: 15,
      deck: ['shinigami']
    },
    cpu: {
      life: 500, mana: 10,
      field: [{ id: 'milia', enchantments: ['parasite'] }, 'token_monster', 'token_monster', 'token_monster', 'token_monster', 'token_monster']
    },
    turnLimit: 1
  }
];

if (typeof module !== 'undefined') module.exports = { QUESTS, BOSS_RUSH_COURSES, PUZZLES };
