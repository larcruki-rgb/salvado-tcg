// カードデータベース — game.htmlから抽出
const CARD_DB=[
{id:'maoria',art:'img/maoria.png',name:'のちの魔王 マオリア',type:'creature',subtype:['人間','勇者','主人公'],cost:7,power:500,toughness:500,abilities:['activated_maoria_flying','activated_maoria'],text:'【応援4】:ターン終了時まで飛行/【応援3】+T:ATK+300点ダメージ',hero:true,copies:1},
{id:'tomo',art:'img/tomo.png',artStyle:'object-position:center 30%;',name:'勇者 トモ',type:'creature',subtype:['人間','勇者','ヒロイン'],cost:8,power:800,toughness:800,abilities:['vigilance','haste'],text:'油断しない,俊足',heroine:true,copies:1},
{id:'izuna',art:'img/izuna.png',name:'魔法使い イズナ',type:'creature',subtype:['人間','魔法使い'],cost:3,power:300,toughness:100,abilities:['flying','activated_izuna'],text:'飛行/【応援2】+T:200点ダメージ',copies:1},
{id:'miiko',art:'img/miiko.png',name:'僧侶 ミーコ',type:'creature',subtype:['人間','僧侶'],cost:3,power:0,toughness:300,abilities:['regen_miiko'],text:'味方破壊時【応援2】蘇生',copies:2},
{id:'parasite',art:'img/parasite.png',name:'魔の寄生体',type:'enchantment',subtype:['エンチャント'],cost:4,abilities:['parasite'],text:'+200/+200,魔王属性付与,【応援1】蘇生,魔物生成,ライフロス',copies:1},
{id:'salvado_cat',art:'img/salvado_cat.png',speed:'sorcery',name:'サルベド猫',type:'support',subtype:['クリエイター','管理者'],cost:5,abilities:['search_creator'],text:'割り込み不可/クリエイター4枚サーチ→1枚捨て',copies:1},
{id:'makkinii',art:'img/makkinii.png',speed:'instant',name:'まっきーに',type:'support',subtype:['クリエイター','ディレクター'],cost:5,abilities:['buff_all'],text:'クリエイター2枚捨てで無料/全体+300/+300',copies:1},
{id:'sakamachi',art:'img/sakamachi.png',speed:'sorcery',name:'坂街透',type:'support',subtype:['クリエイター','イラストレーター'],cost:3,abilities:['search_illustrator'],text:'イラストレーター3枚→2枚手札,1枚ゴミ箱',copies:1},
{id:'kaera',name:'パン屋の娘 カエラ',type:'creature',subtype:['人間','一般人'],cost:1,power:100,toughness:100,abilities:['etb_heal'],text:'登場時:ライフ200点回復',copies:2},
{id:'jk_a',art:'img/jk.png',name:'一般女子高生A',type:'creature',subtype:['人間','一般人'],cost:2,power:100,toughness:100,abilities:['create_token_jk'],text:'【応援2】(2回まで・自分の番の開始で回復):攻撃100 HP100トークン生成',copies:2},
{id:'iron_boss',name:'Aレイスのボス',type:'creature',subtype:['人間','悪'],cost:4,power:200,toughness:300,abilities:['lord_evil'],text:'悪全体+100/+100',copies:1},
{id:'iron_chaser',name:'Aレイスの追手',type:'creature',subtype:['人間','悪'],cost:2,power:100,toughness:200,abilities:['attack_evil_buff'],text:'攻撃時他の悪で+100/+0',copies:2},
{id:'asaki',name:'元掃除屋 アサキ',type:'creature',subtype:['人間','暗殺者','主人公'],cost:5,power:400,toughness:400,abilities:['vigilance','activated_asaki'],text:'油断しない/T:相手の手札を見る',hero:true,copies:1},
{id:'azusa',name:'掃除屋 アズサ',type:'creature',subtype:['人間','暗殺者','ヒロイン'],cost:5,power:400,toughness:300,abilities:['activated_azusa'],text:'2+T:相手の手札からランダムに1枚捨てさせる',heroine:true,copies:1},
{id:'hikaru',art:'img/hikaru.png',speed:'sorcery',name:'ひかる',type:'support',subtype:['クリエイター','イラストレーター'],cost:2,abilities:['draw_tap'],text:'2枚ドロー→視聴者を全タップ',copies:2},
{id:'oyuchi',art:'img/oyuchi.png',speed:'sorcery',name:'おゆち',type:'support',subtype:['クリエイター','イラストレーター'],cost:1,abilities:['draw_illustrator'],text:'1枚ドロー(イラストレーターなら+1)',copies:2},
{id:'nari',art:'img/nari.png',speed:'sorcery',name:'NARI',type:'support',subtype:['クリエイター','イラストレーター'],cost:2,abilities:['look_five'],text:'デッキ上5枚から1枚手札に',copies:1},
{id:'ai_tsubame',art:'img/ai_tsubame.png',speed:'sorcery',name:'愛つばめ',type:'support',subtype:['クリエイター','イラストレーター'],cost:3,abilities:['draw_give'],text:'3枚ドロー→相手が1枚選んで捨て',flavor:'ハッハッハッハッ　へっへっへっへっ　ワンッ！',copies:1},
{id:'ichiko',art:'img/ichiko.png',speed:'instant',name:'いちこ',type:'support',subtype:['クリエイター','声優'],cost:4,abilities:['charm'],text:'4択:300点/500点回復/+200攻/相手-100攻',copies:2},
{id:'douga_sakujo',art:'img/douga_sakujo.jpg',speed:'instant',name:'動画削除',type:'support',subtype:['規約'],cost:3,abilities:['counterspell'],text:'発動された効果1つを打ち消す',copies:2},
{id:'shueki_teishi',art:'img/shueki_teishi.jpg',speed:'instant',name:'収益停止',type:'support',subtype:['規約'],cost:4,abilities:['tap_opp_mana'],text:'相手の視聴者全タップ',copies:1},
{id:'channel_sakujo',art:'img/channel_sakujo.jpg',speed:'sorcery',name:'チャンネル削除',type:'support',subtype:['規約'],cost:6,abilities:['board_wipe'],text:'全場破壊+手札全捨て+7枚引き直し',copies:1},
{id:'shinigami',art:'img/shinigami.png',artStyle:'object-position:center 15%;',name:'死神少女',type:'creature',subtype:['人間','死神'],cost:5,power:200,toughness:300,abilities:['activated_shinigami'],text:'T+LP300:確定除去(蘇生不可)/T+LP200:ランダムハンデス/T+LP500:打ち消し',copies:1},
{id:'jun',art:'img/jun.png',artStyle:'object-fit:contain;background:#1a1a2e;',name:'ジュン',type:'creature',subtype:['人間','主人公'],cost:2,power:100,toughness:200,abilities:['etb_search_shinigami'],text:'登場時:死神少女サーチ',hero:true,copies:1},
{id:'mamachari',art:'img/mamachari.png',name:'ママチャリ暴走族',type:'creature',subtype:['人間','悪'],cost:2,power:200,toughness:100,abilities:['haste'],text:'俊足',copies:2},
{id:'kyamakiri',art:'img/kyamakiri.png',name:'キャマキリ',type:'creature',subtype:['昆虫'],cost:1,power:100,toughness:100,abilities:['attack_power_buff'],text:'攻撃時+200/+0',copies:2},
{id:'milia',art:'img/milia.png',name:'勇者の血族 ミリア',type:'creature',subtype:['人間','勇者','ヒロイン'],cost:4,power:300,toughness:300,abilities:['lord_ally'],text:'他の味方+100/+100',heroine:true,copies:1},
{id:'daria',art:'img/daria.png',artStyle:'object-position:20% 15%;',name:'勇者の兄 ダリア',type:'creature',subtype:['人間','一般人'],cost:3,power:0,toughness:500,abilities:['cannot_attack','block_immune'],text:'攻撃不可/ブロック時ダメージ無効',copies:2},
{id:'douga_henshuu',art:'img/douga_henshuu.jpg',speed:'sorcery',name:'動画編集',type:'support',subtype:['規約'],cost:2,abilities:['debuff_target'],text:'対象-300/-300(ターン終了まで)',copies:2},
{id:'super_chat',art:'img/super_chat.jpg',speed:'instant',name:'投げ銭',type:'support',subtype:['規約'],cost:1,abilities:['buff_target'],text:'味方+300/+300(ターン終了まで)',copies:2},
{id:'kikaku_botsu',art:'img/kikaku_botsu.jpg',speed:'sorcery',name:'企画ボツ',type:'support',subtype:['規約'],cost:4,abilities:['destroy_target'],text:'投稿キャラ1体破壊',copies:2},
{id:'seitokaichou',art:'img/seitokaichou.png',name:'生徒会長ヒロイン',type:'creature',subtype:['人間'],cost:2,power:100,toughness:100,abilities:['vigilance','etb_draw'],text:'油断しない/登場時:1枚ドロー',copies:2},
{id:'osananajimi',art:'img/osananajimi.png?v=2',artStyle:'object-position:60% center;',name:'幼馴染ヒロイン',type:'creature',subtype:['人間'],cost:2,power:100,toughness:100,abilities:['etb_search_hero'],text:'登場時:主人公サーチ',copies:2},
{id:'kanaria',art:'img/kanaria.png',name:'アイドル カナリア',type:'creature',subtype:['人間','ヒロイン'],cost:2,power:100,toughness:100,abilities:['activated_kanaria_mana'],text:'【応援3】+T:デッキトップを視聴者に追加',flavor:'アイドル辞めて烏丸さんと結婚しますっ！',heroine:true,copies:2},
{id:'onna_joushi',art:'img/onna_joushi.png',name:'女上司ヒロイン',type:'creature',subtype:['人間'],cost:2,power:100,toughness:100,abilities:['vigilance','etb_peek_top'],text:'油断しない/登場時:デッキトップ確認→シャッフル可',copies:2},
{id:'shiko_touchou',art:'img/shiko_touchou.png',speed:'sorcery',name:'思考盗聴された！',type:'support',subtype:['サポート'],cost:0,abilities:['peek_hand'],text:'相手の手札を見る',copies:1},
{id:'seishun_kiben',art:'img/seishun_kiben.png',speed:'instant',name:'青春詭弁',type:'support',subtype:['クリエイター','ライター'],cost:5,abilities:['free_summon_hero'],text:'割り込み/手札の主人公/ヒロインを無料投稿',copies:1},
{id:'kanwa_kyuudai',art:'img/kanwa_kyuudai.png',artStyle:'object-position:center 80%;',speed:'instant',name:'閑話休題',type:'support',subtype:['サポート'],cost:5,abilities:['all_tap'],text:'割り込み/全投稿キャラタップ',copies:2},
{id:'salvado_cat_yarakashi',art:'img/salvado_cat_yarakashi.jpg',speed:'sorcery',name:'サルベド猫のやらかし',type:'support',subtype:['クリエイター','管理者'],cost:6,abilities:['destroy_no_regen'],text:'割り込み不可/確定除去(蘇生不可)',copies:1},
{id:'ark',art:'img/ark.png',artStyle:'object-position:center 30%;',name:'魔王の血族 アーク',type:'creature',subtype:['人間','魔王','主人公'],cost:8,power:500,toughness:500,abilities:['debuff_opp'],text:'相手全体-100/-100',hero:true,copies:1},
{id:'99wari',art:'img/99wari.png',speed:'sorcery',name:'99割間違いない',type:'support',subtype:['サポート'],cost:9,abilities:['99wari'],text:'LP900支払い/相手全投稿キャラ破壊+相手手札全捨て',copies:1},
{id:'imouto',art:'img/imouto.png',name:'妹系ヒロイン',type:'creature',subtype:['人間'],cost:1,power:100,toughness:100,abilities:['haste'],text:'俊足',copies:2},
{id:'katorina',art:'img/katorina.png',speed:'sorcery',name:'かとりーな',type:'support',subtype:['クリエイター','イラストレーター'],cost:4,abilities:['create_token_v'],text:'Vトークン2体生成',flavor:'おつりーな、ごきげんよう！ばいばーい！',copies:2},
{id:'akapo',art:'img/akapo.jpg',speed:'instant',name:'あかぽ',type:'support',subtype:['クリエイター','イラストレーター'],cost:2,abilities:['buff_power_target'],text:'割り込み/味方1体+500/+0',copies:2},
{id:'komi',art:'img/komi.png',speed:'instant',name:'komi',type:'support',subtype:['クリエイター','イラストレーター'],cost:1,abilities:['heal_all'],text:'割り込み/味方全投稿キャラのダメージ全回復/LP300回復',flavor:'肉まん食べたい',copies:2},
{id:'ki_no_sei',art:'img/ki_no_sei.png',name:'木の精',type:'enchantment',subtype:['エンチャント'],cost:2,abilities:['block_immune'],text:'ブロック時ダメージ無効',copies:2},
{id:'nanase',art:'img/nanase.png',speed:'sorcery',name:'ななせ',type:'support',subtype:['クリエイター','イラストレーター'],cost:2,abilities:['draw_to'],text:'手札が4枚になるようにドロー',copies:2},
{id:'mensetsu_kan',art:'img/mensetsu_kan.png',name:'面接官ヒロイン',type:'creature',subtype:['人間'],cost:3,power:100,toughness:200,abilities:['etb_destroy_hero'],text:'登場時:相手の主人公1体破壊',flavor:'私をフった理由を答えなさい',copies:2},
{id:'reichen',art:'img/reichen.png',artStyle:'object-position:center 30%;',name:'賢者 レイチェン',type:'creature',subtype:['人間','賢者','ヒロイン'],cost:4,power:200,toughness:300,abilities:['activated_reichen_heal','activated_reichen_dmg'],text:'【応援1】味方1体全回復/【応援4】+T:相手1体に500ダメージ',heroine:true,copies:1},
{id:'sagi',art:'img/sagi.png',artStyle:'object-position:center 30%;',name:'盗賊 サギ',type:'creature',subtype:['人間','盗賊','主人公'],cost:4,power:200,toughness:200,abilities:['haste','vigilance','activated_sagi_counter','activated_sagi_recover'],text:'俊足,油断しない/【応援3】+T+手札1枚:打ち消し/【応援4】墓地回収',hero:true,copies:1},
{id:'gomo',art:'img/gomo.png',speed:'sorcery',name:'ごも',type:'support',subtype:['クリエイター','イラストレーター'],cost:4,abilities:['search_heroine'],text:'ヒロイン2枚サーチ',copies:2},
{id:'dansou',art:'img/dansou.png',name:'男装系ヒロイン',type:'creature',subtype:['人間'],cost:3,power:100,toughness:300,abilities:['activated_dansou_buff'],text:'【応援3】:攻撃+200',flavor:'まぁ僕は女だけどね？',copies:2},
{id:'alminium',art:'img/alminium.png',name:'頭にアルミホイルを巻く',type:'enchantment',subtype:['エンチャント'],cost:4,abilities:['untargetable'],text:'効果の対象にならない',flavor:'これで電波は遮断できる……！',copies:2},
{id:'healthy_sleep',art:'img/healthy_sleep.png',name:'夜しか眠れない健康的な生活',type:'enchantment',subtype:['エンチャント'],cost:1,abilities:['healthy_sleep'],text:'HP+300',flavor:'すごく健康的だ…',copies:2},
{id:'yashiro',art:'img/yashiro.png',speed:'instant',name:'山岩ヤシロ',type:'support',subtype:['クリエイター','イラストレーター'],cost:4,abilities:['draw_life'],text:'割り込み/LP500支払い/3枚ドロー',copies:2},
{id:'yuri',art:'img/yuri.png',name:'アンドロイド ユリ',type:'creature',subtype:['人間','アンドロイド','ヒロイン'],cost:3,power:200,toughness:200,abilities:['enchant_boost'],text:'エンチャント1つにつき+100/+100',flavor:'ほら見てください。手首の関節を回転させられるんです',heroine:true,copies:1},
{id:'smasher',art:'img/smasher.png',name:'戦術兵器スマッシャー',type:'enchantment',subtype:['エンチャント'],cost:3,abilities:['smasher'],text:'+100/+100,俊足/ユリ装備時:+200/+200,俊足,飛行',flavor:'私専用に作られた戦闘用外部ユニット――識別名はスマッシャー',copies:1},
{id:'douga_fukugen',art:'img/douga_fukugen.png',speed:'instant',name:'動画復元',type:'support',subtype:['規約'],cost:5,abilities:['grave_play'],text:'割り込み/ゴミ箱から投稿キャラ1体無料投稿',copies:2},
{id:'impression_seigen',art:'img/impression_seigen.jpg',speed:'instant',name:'インプレッション制限',type:'support',subtype:['規約'],cost:7,abilities:['debuff_all_500'],text:'割り込み/全キャラ-500/-500',flavor:'そういえばしばらくおすすめ欄で見てないな…',copies:2},
{id:'rena',art:'img/rena.png',artStyle:'object-position:center 15%;',name:'地縛霊 レナ',type:'enchantment',subtype:['エンチャント'],cost:3,abilities:['rena_flying','rena_regen'],text:'飛行/【応援3】蘇生',copies:2},
{id:'suisosui',art:'img/suisosui.png',name:'水素水でナンパする男',type:'creature',subtype:['人間','一般人'],cost:2,power:100,toughness:100,abilities:['etb_bounce_heroine'],text:'登場時:全ヒロインを手札に戻す',flavor:'水素水の美味しいお店行かない？',copies:2},
// ---- 2026-10 追加(クエスト報酬)。copies を書かない＝既定デッキ・CPUの山札(buildDeck(null))に入らない ----
{id:'zeratine',art:'img/zeratine.png',artStyle:'object-position:center 20%;',name:'大食冠 ゼラチネ',type:'creature',subtype:['魔王','13魔王','ヒロイン'],cost:6,power:300,toughness:300,abilities:['activated_zeratine_split','activated_zeratine_eat'],text:'【分裂】応援3+T+自身を生贄:残りHP÷100体のゼラチネ子供(100/100)を出す(最大10体)/【捕食】味方1体を生贄:その元の攻撃・HP分 永続強化(1回使うと次の自分の番まで不可)',flavor:'私はスライムだぞ？',heroine:true,acquire:'quest',deckMax:2},
{id:'lead',art:'img/lead.png',artStyle:'object-position:center 30%;',name:'店主 リード',type:'creature',subtype:['料理人','主人公'],cost:2,power:100,toughness:100,abilities:['activated_lead_search'],text:'【応援3】+T:山札からキャラをランダムに1枚手札に',flavor:'はいどうぞ。サンドイッチだ',hero:true,acquire:'quest',deckMax:2},
{id:'daisuke_dare',art:'img/daisuke_dare.png',artStyle:'object-position:62% center;',speed:'instant',name:'ダイスケ誰その男',type:'support',subtype:['サポート'],cost:2,abilities:['transform_heroes'],text:'割り込み/場の全ての主人公をダイスケ(100/100)に変える',acquire:'quest',deckMax:4},
{id:'kawauso',release:'kawauso',acquire:'quest',art:'img/kawauso.jpg',name:'かわうそ',type:'creature',subtype:['動物'],cost:1,power:100,toughness:100,abilities:['lord_kawauso'],text:'自分のかわうそトークンの攻撃+100(重複しない)',flavor:'かわうそ',deckMax:4},
{id:'kawauso_kawauso',release:'kawauso',acquire:'quest',art:'img/kawauso_kawauso.jpg',speed:'sorcery',name:'かわうそかわうそ',type:'support',subtype:['サポート'],cost:3,abilities:['create_token_kawauso'],text:'かわうそトークン(100/100)を2体生成',deckMax:4},
{id:'kawauso_kawaiso',release:'kawauso',acquire:'quest',art:'img/kawauso_kawaiso.jpg',speed:'instant',name:'かわうそかわいそ',type:'support',subtype:['サポート'],cost:1,abilities:['sacrifice_kawauso'],text:'割り込み/自分のかわうそ全破壊(蘇生不可)→数×100ダメージ+数×100回復',flavor:'全部、あなたのおかげです',deckMax:4},
// ---- 2026-11 十三魔王の追加(公開グループ maou13)。copies 無し＝既定デッキ・CPUの山札に入らない。2026-11-19 ケーさん決定: クエスト quest_10 の報酬(acquire:'quest') ----
{id:'orion',release:'maou13',acquire:'quest',art:'img/orion.jpg',artEnchanted:{holy_sword:'img/orion_sword.jpg'},name:'自覚なき勇者 オリオン',type:'creature',subtype:['人間','勇者','主人公'],cost:2,power:100,toughness:100,abilities:['etb_search_holy_sword'],text:'登場時:デッキから「勇者の聖剣」を1枚手札に',flavor:'そうだ…僕は勇者だ',hero:true,deckMax:2},
{id:'holy_sword',release:'maou13',acquire:'quest',art:'img/holy_sword.jpg',name:'勇者の聖剣',type:'enchantment',subtype:['エンチャント'],cost:3,abilities:['holy_sword'],text:'勇者専用/+300/+300,俊足,油断しない,【応援3】+T:相手の13魔王・魔王・魔物を破壊(蘇生不可・割り込み不可)',flavor:'魔王を倒すことができるのは、聖剣に選ばれた勇者のみ',deckMax:2},
{id:'captain_joe',release:'maou13',acquire:'quest',art:'img/captain_joe.jpg',name:'冥海主 キャプテン・ジョー',type:'creature',subtype:['魔王','13魔王','ヒロイン'],cost:4,power:100,toughness:200,abilities:['activated_joe_shark','activated_joe_buff'],text:'【応援2】:サメ魔物トークン(100/100)を投稿/【応援2】:自分以外の自分の13魔王・魔王・魔物+100/+100(ターン終了まで)',flavor:'今宵もあたし様のライブが…始まる！',heroine:true,deckMax:2},
{id:'black_vortex',release:'maou13',acquire:'quest',art:'img/black_vortex.jpg',name:'ブラックヴォルテックス号',type:'creature',subtype:['船'],cost:3,power:0,toughness:300,abilities:['cannot_attack','cannot_block','lord_monster','regen_black_vortex'],text:'攻撃・ブロック不可/自分の魔物+100/+100/自分の13魔王・魔王・魔物の破壊時、これを生贄(蘇生不可)にして蘇生',flavor:'たらら～♪',deckMax:2},
{id:'menhera',release:'maou13',acquire:'quest',art:'img/menhera.jpg',name:'メンヘラヒロイン',type:'creature',subtype:['人間'],cost:2,power:100,toughness:100,abilities:['menhera_power'],text:'場のヒロイン1体につき攻撃+100',flavor:'私以外の女と話さないで',deckMax:4},
{id:'yandere',release:'maou13',acquire:'quest',art:'img/yandere.jpg',name:'ヤンデレヒロイン',type:'creature',subtype:['人間'],cost:2,power:100,toughness:100,abilities:['yandere_power'],text:'自分のゴミ箱の主人公1枚につき攻撃+100',flavor:'あなたは私のことだけを見ていてくださいね',deckMax:4},
// ---- 2026-12 「傷つくあなたが好き」の2枚(公開グループ ousatsu)。copies 無し。クエスト quest_11 の報酬。絵は元の漫画の清書から(ステイル=29ページ1コマ目・アトリア=15ページ1コマ目。2026-12-01 オーナー確定) ----
{id:'steil',release:'ousatsu',acquire:'quest',art:'img/steil.jpg',name:'勇者 ステイル',type:'creature',subtype:['人間','勇者','主人公'],cost:4,power:400,toughness:400,abilities:[],text:'',flavor:'僕は勇者ステイル！ お前を倒す者の名だ！',hero:true,deckMax:2},
{id:'atria',release:'ousatsu',acquire:'quest',art:'img/atria.jpg',name:'鏖殺公 アトリア',type:'creature',subtype:['魔王','13魔王','ヒロイン'],cost:5,power:400,toughness:200,abilities:['activated_atria_heal','regen_atria','atria_joy'],text:'【応援1】味方1体全回復/自分以外の味方の破壊時【応援3】で蘇生/自分の主人公が戦闘ダメージを受けるたび攻撃+100(場にいる間)',flavor:'素晴らしい。回復します',heroine:true,deckMax:2},
// ---- 2026-12 メンバーシップ限定コンテンツ(公開グループ ousatsu。ステイル・アトリアと同時に出す=オーナー 12/1)。入手もステイル・アトリアと同じ quest_11 の報酬(acquire:'quest'。オーナー 12/2「アトリアとかと一緒でOK」)。copies 無し(既定の山札・CPUの山札には入らない)。絵はまだ無い(できたら art に本番の絶対URLを書けば、アプリを更新せずに出る) ----
{id:'membership',release:'ousatsu',acquire:'quest',speed:'sorcery',name:'メンバーシップ限定コンテンツ',type:'support',subtype:['規約'],cost:2,abilities:['membership'],text:'割り込み不可・打ち消し不可/手札のカード1枚を、そのコストを払って使う。そのカードも打ち消されず、割り込まれない',flavor:'課金で手に入る、あなただけの限定コンテンツにゃ！',deckMax:2},
{id:'lucia',art:'img/lucia.png',artStyle:'object-position:center 30%;',name:'ドラゴン娘 ルシア',type:'creature',subtype:['人間','ドラゴン','ヒロイン'],cost:4,power:200,toughness:200,abilities:['activated_lucia_dragon','activated_lucia_breath'],text:'【応援3】(1ターンに1度):+300/+300飛行/【応援5】+T:自身以外全体200ダメージ',flavor:'なあ、アルス。こいつ食べていい？',heroine:true,copies:2},
];

// デッキに入れられる上限枚数。サーバーの検証(server/deckValidation.js)とクライアントのデッキ編集で同じ値を使う。
// copies(既定デッキに入れる枚数)とは別物。新しいカードは定義に deckMax を直接書く
const DECK_MAX={
  '99wari':1,sagi:1,shinigami:1,
  kanaria:2,alminium:2,suisosui:2,maoria:2,tomo:2,asaki:2,azusa:2,jun:2,ark:2,milia:2,reichen:2,yuri:2,smasher:2,lucia:2,makkinii:2,nari:2,ai_tsubame:2,salvado_cat_yarakashi:2,salvado_cat:2,channel_sakujo:2,impression_seigen:2,
  seitokaichou:4,osananajimi:4,onna_joushi:4,imouto:4,mensetsu_kan:4,dansou:4,ki_no_sei:4,healthy_sleep:4,jk_a:4,mamachari:4,kyamakiri:4,shiko_touchou:4,kanwa_kyuudai:4,izuna:4,miiko:4,parasite:4,kaera:4,iron_chaser:4,iron_boss:4,daria:4,rena:4,sakamachi:4,hikaru:4,oyuchi:4,gomo:4,katorina:4,nanase:4,yashiro:4,akapo:4,komi:4,ichiko:4,seishun_kiben:4,douga_sakujo:4,shueki_teishi:4,kikaku_botsu:4,douga_henshuu:4,super_chat:4,douga_fukugen:4,
};
CARD_DB.forEach(c=>{ if(c.deckMax===undefined) c.deckMax=DECK_MAX[c.id]; });
// 公開前は旧上限を使うカード(2026-11-15 の更新でサギ・死神少女を 2枚→1枚に)。
// 鍵は公開グループ名(release.js の groups)。そのグループが非公開の間だけ、サーバーの検証はここの枚数を上限にする(古いアプリの人が急に弾かれないように)。
// 公開後は不要になるので、落ち着いたらこの表ごと消してよい
// 2026-11-29: サルベド猫を 4枚→2枚(レアに昇格)。十三魔王(maou13)の公開と同時に効く
const DECK_MAX_BEFORE_RELEASE={ kawauso:{ sagi:2, shinigami:2 }, maou13:{ salvado_cat:4 } };

const TOKEN_MONSTER={id:'token_monster',name:'魔物',type:'creature',subtype:['魔物'],cost:0,power:100,toughness:100,abilities:[],text:'トークン',isToken:true};
const TOKEN_JK={id:'token_jk',name:'女子高生',type:'creature',subtype:['人間','一般人'],cost:0,power:100,toughness:100,abilities:[],text:'トークン',isToken:true};
// V トークンの絵(1体目=かとりーな、2体目=けゔぃん。かとりーなが2体出す時にこの順で付ける)。id はどちらも token_v のまま。
// あとから足した絵はアプリに同梱されていないので、どの版のアプリでも出るよう、サーバーの絵を絶対URLで指す(ブラウザ版も同じ絵を読む)。
// 手元のサーバーで確かめる時は、環境変数 ART_HOST='' で相対パス(img/…)に戻せる
var ART_HOST=(typeof process!=='undefined'&&process.env&&typeof process.env.ART_HOST==='string')?process.env.ART_HOST:'https://game.sarubedo.jp/';
const TOKEN_V_ARTS=[ART_HOST+'img/token_v_katorina.jpg',ART_HOST+'img/token_v_kevin.jpg'];
const TOKEN_V={id:'token_v',art:TOKEN_V_ARTS[0],name:'V',type:'creature',subtype:['V'],cost:0,power:200,toughness:200,abilities:[],text:'トークン',isToken:true};
const TOKEN_ZERATINE_CHILD={id:'token_zeratine_child',art:'img/token_zeratine_child.png',artStyle:'object-position:35% 25%;',name:'ゼラチネ子供',type:'creature',subtype:['スライム','魔物'],cost:0,power:100,toughness:100,abilities:[],text:'トークン',isToken:true};
const TOKEN_KAWAUSO={id:'token_kawauso',art:'img/token_kawauso.jpg',name:'かわうそ',type:'creature',subtype:['動物'],cost:0,power:100,toughness:100,abilities:[],text:'トークン',isToken:true};
const TOKEN_SHARK={id:'token_shark',art:'img/token_shark.jpg',name:'サメ魔物',type:'creature',subtype:['魔物'],cost:0,power:100,toughness:100,abilities:[],text:'トークン',isToken:true}; // キャプテン・ジョーが出す
const TOKEN_DAISUKE={id:'token_daisuke',art:'img/token_daisuke.png',artStyle:'object-position:center 30%;',name:'ダイスケ',type:'creature',subtype:['人間'],cost:0,power:100,toughness:100,abilities:[],text:'トークン',isToken:true};

// カード固有番号(uid)の採番はここ1か所。乱数9桁+通し番号で、同じ番号は二度と出ない。
// 場に入り直す時(GameState._enterField)もこれで振り直す(戻ってきたカードは別物として扱う)
var _uidSeq=0;
function newUid(){_uidSeq++;return Math.random().toString(36).substr(2,9)+_uidSeq.toString(36);}

// 付いているエンチャントで絵が変わるカード(artEnchanted)は、その絵を返す。例: 聖剣を持ったオリオン
function cardArt(c){if(c&&c.artEnchanted&&c.enchantments){for(var i=0;i<c.enchantments.length;i++){var a=c.artEnchanted[c.enchantments[i].id];if(a)return a;}}return c?c.art:undefined;}
function makeCard(c){return{...c,abilities:[...(c.abilities||[])],subtype:[...(c.subtype||[])],uid:newUid(),damage:0,summonSick:true,tapped:false,enchantments:[],counters:[],tempBuff:{power:0,toughness:0}};}

function buildDeck(deckDef){
  let deck=[];
  if(deckDef&&Array.isArray(deckDef)){
    deckDef.forEach(d=>{let c=CARD_DB.find(x=>x.id===d.id);if(c){for(let i=0;i<d.count;i++)deck.push(makeCard(c));}});
  }else{
    CARD_DB.forEach(c=>{for(let i=0;i<c.copies;i++)deck.push(makeCard(c));});
  }
  for(let i=deck.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[deck[i],deck[j]]=[deck[j],deck[i]];}
  return deck;
}

// 初期デッキ(60枚)。デッキを一度も編集していない人が使う。どれを使うかはサーバーの設定 starter_deck(既定 fantasy)で、月ごとに差し替える。
// 以前は未指定のデッキ＝全カード98枚(buildDeck のフォールバック)で、初めての人が98枚デッキで戦っていた。クライアントの THEME_DECKS と同じ内容
const STARTER_DECKS={
  lovecome:[{id:'seitokaichou',count:3},{id:'osananajimi',count:3},{id:'onna_joushi',count:3},{id:'imouto',count:3},{id:'mensetsu_kan',count:3},{id:'dansou',count:3},{id:'jk_a',count:2},{id:'mamachari',count:2},{id:'kyamakiri',count:2},{id:'ki_no_sei',count:2},{id:'alminium',count:2},{id:'kanwa_kyuudai',count:2},{id:'shiko_touchou',count:1},{id:'99wari',count:1},{id:'healthy_sleep',count:2},{id:'milia',count:2},{id:'reichen',count:2},{id:'izuna',count:2},{id:'ark',count:1},{id:'maoria',count:1},{id:'sagi',count:1},{id:'tomo',count:1},{id:'oyuchi',count:2},{id:'nanase',count:2},{id:'komi',count:1},{id:'akapo',count:1},{id:'gomo',count:2},{id:'super_chat',count:2},{id:'kikaku_botsu',count:2},{id:'katorina',count:2},{id:'kanaria',count:2}],
  fantasy:[{id:'maoria',count:2},{id:'tomo',count:2},{id:'izuna',count:3},{id:'miiko',count:3},{id:'parasite',count:1},{id:'asaki',count:2},{id:'azusa',count:2},{id:'kaera',count:2},{id:'iron_chaser',count:2},{id:'iron_boss',count:1},{id:'shinigami',count:1},{id:'jun',count:2},{id:'ark',count:2},{id:'milia',count:2},{id:'daria',count:2},{id:'reichen',count:2},{id:'sagi',count:1},{id:'mamachari',count:2},{id:'yuri',count:1},{id:'smasher',count:1},{id:'lucia',count:2},{id:'rena',count:1},{id:'seitokaichou',count:2},{id:'osananajimi',count:2},{id:'imouto',count:2},{id:'hikaru',count:2},{id:'oyuchi',count:2},{id:'nanase',count:2},{id:'komi',count:2},{id:'akapo',count:2},{id:'gomo',count:1},{id:'kikaku_botsu',count:2},{id:'super_chat',count:2}],
  creator:[{id:'salvado_cat',count:1},{id:'makkinii',count:1},{id:'akapo',count:2},{id:'nanase',count:2},{id:'gomo',count:2},{id:'komi',count:2},{id:'yashiro',count:2},{id:'katorina',count:2},{id:'sakamachi',count:1},{id:'hikaru',count:2},{id:'oyuchi',count:2},{id:'nari',count:1},{id:'ai_tsubame',count:1},{id:'ichiko',count:1},{id:'seishun_kiben',count:1},{id:'channel_sakujo',count:1},{id:'salvado_cat_yarakashi',count:1},{id:'douga_sakujo',count:2},{id:'shueki_teishi',count:1},{id:'kikaku_botsu',count:2},{id:'douga_henshuu',count:2},{id:'super_chat',count:2},{id:'impression_seigen',count:1},{id:'douga_fukugen',count:2},{id:'seitokaichou',count:2},{id:'osananajimi',count:2},{id:'mensetsu_kan',count:2},{id:'dansou',count:2},{id:'jk_a',count:2},{id:'imouto',count:2},{id:'milia',count:1},{id:'reichen',count:1},{id:'shinigami',count:1},{id:'jun',count:1},{id:'maoria',count:1},{id:'izuna',count:1},{id:'tomo',count:1},{id:'ark',count:1},{id:'sagi',count:1},{id:'azusa',count:1},{id:'mamachari',count:1}]
};

// 取得種別の既定値: 全既存カードは無料・無制限(acquire:'free')。
// 将来のガチャカードは定義に acquire:'gacha' を書けば deckValidation の所有チェック対象になる。
CARD_DB.forEach(c=>{ if(!c.acquire) c.acquire='free'; });

// アプリ(ネイティブ)の時だけ、更新確認のスクリプトをサーバーから読み込む(shared/app_gate.js)。
// このファイルはアプリでも起動のたびにサーバーから読まれるので、配布済みの古いアプリにも確認が届く。
// サーバー(Node)がこのファイルを require した時と、ブラウザ版では何もしない
if(typeof window!=='undefined'&&typeof document!=='undefined'&&window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()){
  try{var _gate=document.createElement('script');_gate.src='https://game.sarubedo.jp/shared/app_gate.js?t='+Date.now();(document.head||document.documentElement).appendChild(_gate);}catch(e){}
}

// V トークンの絵は、カード枠の猫耳や縁に隠れる所(髪のてっぺん・リボンの端など)がちゃんと描かれていない。
// 枠なしで絵が出る所では、絵を寄せて、描かれている範囲の内側だけを見せる(拡大したカードは変えない)。
// どこを映すかはケーさんが PSD の枠で決めた(2026-11-23。~/Desktop/Vトークン_枠調整/、読み方は tools/vtoken_frames/README.txt)。
//   値は [倍率, 寄せx%, 寄せy%]。絵 790x518 のうち映る範囲は 縦=518/倍率、横=縦×箱の横÷縦、
//   左端=寄せx×(790-横)、上端=寄せy×(518-縦)。数字を手で直さず、PSD を読み直して入れること
//   field=場の小さいカード(スマホ縦・PC) / fieldL=同じくスマホ横 / attack=攻撃の瞬間の演出 / block=ブロック選びの小さい絵(field の枠に合わせた値)
const TOKEN_V_VIEWS={
  katorina:{field:[1.2047,54.15,93.18],fieldL:[1.2075,51.51,93.26],attack:[1.2047,52.32,93.18],block:[1.2047,54.64,93.18]},
  kevin:{field:[1.216,25.82,91.3],fieldL:[1.2131,39.1,89.01],attack:[1.2188,36.66,89.25],block:[1.216,23.2,91.3]}
};
// 見た目の指定だが、配布済みのアプリの style.css は変えられないので、起動のたびにサーバーから読まれるこのファイルから足す。
//   object-position は、箱より横長の絵のどの横位置を箱に入れるか(これが無いと絵の左右の端のほうは映せない)。
//   ブロック選びの絵は外側に切り取る箱が無いので、clip-path で同じ範囲を切る。金色の縁(1px)があると絵の入る範囲が
//   縁の内側にずれて計算と合わず、切った後に縁が一部だけ残るので縁を無くす(縁は client.js が要素に直接書いているので !important が要る)
function tokenVCss(views){
  var out='';
  var base=function(v){return 'object-position:'+v[1]+'% 50%;transform:scale('+v[0]+');transform-origin:'+v[1]+'% '+v[2]+'%;';};
  Object.keys(views).forEach(function(who){
    var v=views[who],img='img[src*="token_v_'+who+'"]';
    out+='.mini-card .mc-art '+img+'{'+base(v.field)+'}';
    out+='.is-landscape .mini-card .mc-art '+img+'{'+base(v.fieldL)+'}';
    out+='.combat-card-img '+img+'{'+base(v.attack)+'}';
    var b=v.block,k=1-1/b[0],f=function(n){return (Math.round(n*100)/100)+'%';};
    out+='.blk-atk>'+img+'{'+base(b)+'clip-path:inset('+f(b[2]*k)+' '+f((100-b[1])*k)+' '+f((100-b[2])*k)+' '+f(b[1]*k)+' round 3px);border:0!important;}';
  });
  return out;
}
const TOKEN_V_MINI_CSS=tokenVCss(TOKEN_V_VIEWS);
if(typeof document!=='undefined'){
  try{var _tvCss=document.createElement('style');_tvCss.textContent=TOKEN_V_MINI_CSS;(document.head||document.documentElement).appendChild(_tvCss);}catch(e){}
}

// ---- 配布済みアプリの表示を、サーバー側の効果変更に合わせる(2026-11-29 の調整から) ----
// アプリは client.js を同梱していて、拡大カードの説明文(CARD_FULL_TEXT)・デッキ編集の一覧(DECK_CARDS の text/max)・
// レア判定(CREATOR_IDS)・能力ボタンの条件(showAbilitySelect)が中に入っている。効果だけサーバーで変えると、アプリを作り直すまで表示が古いままになる。
// このファイルはアプリでも起動のたびにサーバーから読まれるので、ここから「同梱の版が古い時だけ」上書きする。
// 新しい client.js には同じ内容を直接書く(tests/balance_1129.test.js が、ここの値と client.js の値が同じかを照合する)。
// 次に効果を変える時: OLD_APP_PATCH に足し、untilClientV を「その変更を直接書いた client.js の版 - 1」にする
const OLD_APP_PATCH={
  untilClientV:165, // 同梱の client.js がこの版以下の時だけ当てる(166 から中身が直っている)
  fullText:{
    salvado_cat:'このカードには割り込めない（打ち消しもできない）。<br>デッキからクリエイターカードを4枚選び、ランダムで1枚をゴミ箱に捨て、残り3枚を手札に加える。',
    jk_a:'<span class="cost-inline">【応援2】：</span>攻撃100 HP100の女子高生トークンを1体生成する。<br>この能力は2回まで使える。使った回数は、自分のターンの開始時に元に戻る（相手のターン中に使った分も数える）。<br><br><span class="card-flavor">「ねー、あの子も呼んでいいー？」</span>',
    yashiro:'<span class="keyword">割り込み</span><br>LP500を支払い、カードを3枚ドローする。',
    hikaru:'カードを2枚ドローする。その後、あなたの全ての視聴者をタップする。',
    zeratine:'<span class="cost-inline">【分裂】応援3＋タップ：</span>このカードを生贄に捧げる。残りHP÷100体の「ゼラチネ子供」(100/100)を出す(最大10体)。<br><span class="cost-inline">【捕食】：</span>自分の他のキャラ1体を生贄に捧げる。その<span class="keyword">元の</span>攻撃・HP分、このカードを強化する(場にいる間)。捕食は1回使うと、次の自分のターンの開始時まで使えない。<br><br><span class="card-flavor">「私はスライムだぞ？」</span>'
  },
  deckRows:['salvado_cat','jk_a','yashiro','hikaru','zeratine'], // デッキ編集の一覧: text と max を CARD_DB(text / deckMax)に合わせる
  rare:['salvado_cat'],                     // 2枚制限のクリエイターをレア枠にする(同梱版は「クリエイターはノーマル」と決め打ちしている)
  // モーダルの文言の置き換え [モーダルの種類, 古い文言, 新しい文言]
  modalText:[['pick','4枚選択 → 2枚手札・1枚ゴミ箱','4枚選択 → 3枚手札・1枚ゴミ箱']],
  jkLabel:'トークン(【応援2】・あと{n}回)', jkCost:2, jkLimit:2, // {n}=残り回数(サーバーの状態 useLeft。無ければ上限)
  eatLabel:'【捕食】味方1体を生贄' // ゼラチネの捕食(タップ不要・1回まで。同梱版は、タップしていない時だけ「タップ＋」と書いたボタンを、回数に関係なく出す)
};
// 能力のモーダル(同梱版の showAbilitySelect が作った HTML)を、女子高生の「応援2・2回まで」に合わせて直す。
// 同梱版は「応援3以上の時だけ、応援3と書いたボタンを出す」。応援がちょうど2の時はボタンが無いので足し、使い切った時は外す。
// field=自分の場(サーバーから来た状態。onceUsed に使い切った能力が入る)、mana=タップしていない視聴者の数
function oldAppAbilityHtml(h,field,mana,patch){
  try{
    var P=patch||OLD_APP_PATCH;
    var btn=function(i,left){return '<br><button style="margin:2px;padding:2px 6px;font-size:10px;" onclick="closeModal();doActivate('+i+',\'create_token_jk\')">'+P.jkLabel.replace('{n}',left)+'</button>';};
    // 1) 同梱版が出した女子高生のボタンを一度すべて外す(女子高生の能力はこれ1つなので、枠ごと消える)
    h=h.replace(/<div style="[^"]*"><b>[^<]*<\/b><br><button[^>]*doActivate\(\d+,'create_token_jk'\)[^>]*>[^<]*<\/button><\/div>/g,'');
    h=h.replace(/<br><button[^>]*doActivate\(\d+,'create_token_jk'\)[^>]*>[^<]*<\/button>/g,''); // ほかの能力と同じ枠に入っていた時
    // 2) 使える女子高生の分だけ、新しい条件(応援2以上・使い切っていない)で足す
    var add='';
    // 3) ゼラチネの捕食: 同梱版のボタンは文言だけ直す。タップ中で同梱版がボタンを出していない時は足す(食べる相手がいる時だけ)。
    //    使い切っている時(onceUsed)は、同梱版が出したボタンを外し、足しもしない。ボタンが無くなって名前だけ残った枠は消す
    (field||[]).forEach(function(c,i){
      if(!c||!c.onceUsed||c.onceUsed.indexOf('activated_zeratine_eat')<0) return;
      h=h.split('<br><button style="margin:2px;padding:2px 6px;font-size:10px;" onclick="closeModal();doActivate('+i+',\'activated_zeratine_eat\')">【捕食】タップ＋味方1体を生贄</button>').join('');
    });
    h=h.replace(/<div style="background:#2c2c3a;[^"]*"><b>[^<]*<\/b><\/div>/g,'');
    h=h.replace(/(<button[^>]*doActivate\(\d+,'activated_zeratine_eat'\)[^>]*>)[^<]*(<\/button>)/g,function(m,a,b){return a+P.eatLabel+b;});
    (field||[]).forEach(function(c,i){
      if(!c||!c.abilities||c.abilities.indexOf('activated_zeratine_eat')<0) return;
      if(c.onceUsed&&c.onceUsed.indexOf('activated_zeratine_eat')>=0) return;
      if(h.indexOf("doActivate("+i+",'activated_zeratine_eat')")>=0) return;
      if(!(field||[]).some(function(f){return f&&f!==c&&f.type==='creature';})) return;
      add+='<div style="background:#2c2c3a;padding:8px;border:1px solid #8a7d5a;border-radius:6px;min-width:100px;text-align:center;"><b>'+c.name+'</b><br><button style="margin:2px;padding:2px 6px;font-size:10px;" onclick="closeModal();doActivate('+i+',\'activated_zeratine_eat\')">'+P.eatLabel+'</button></div>';
    });
    (field||[]).forEach(function(c,i){
      if(!c||!c.abilities||c.abilities.indexOf('create_token_jk')<0) return;
      if(mana<P.jkCost) return;
      if(c.onceUsed&&c.onceUsed.indexOf('create_token_jk')>=0) return;
      var left=(c.useLeft&&typeof c.useLeft.create_token_jk==='number')?c.useLeft.create_token_jk:P.jkLimit;
      if(left<=0) return;
      add+='<div style="background:#2c2c3a;padding:8px;border:1px solid #8a7d5a;border-radius:6px;min-width:100px;text-align:center;"><b>'+c.name+'</b>'+btn(i,left)+'</div>';
    });
    if(add){
      var tail='</div><button onclick="closeModal()">戻る</button>';
      var at=h.lastIndexOf(tail);
      h=at>=0?h.slice(0,at)+add+h.slice(at):h+add;
    }
  }catch(e){}
  return h;
}
function applyOldAppPatch(){
  try{
    var P=OLD_APP_PATCH;
    if(typeof CLIENT_V==='undefined'||CLIENT_V>P.untilClientV) return false;
    if(typeof CARD_FULL_TEXT!=='undefined') Object.keys(P.fullText).forEach(function(id){CARD_FULL_TEXT[id]=P.fullText[id];});
    if(typeof DECK_CARDS!=='undefined') P.deckRows.forEach(function(id){
      var row=DECK_CARDS.find(function(d){return d.id===id;}),c=CARD_DB.find(function(d){return d.id===id;});
      if(row&&c){row.text=c.text;row.max=c.deckMax;}
    });
    if(typeof CREATOR_IDS!=='undefined') P.rare.forEach(function(id){var k=CREATOR_IDS.indexOf(id);if(k>=0)CREATOR_IDS.splice(k,1);});
    if(typeof showModal==='function'&&!showModal._oldAppPatched){
      var orig=showModal;
      var wrapped=function(h,mode){
        try{
          if(typeof h==='string'){
            P.modalText.forEach(function(r){if(mode===r[0]&&h.indexOf(r[1])>=0)h=h.split(r[1]).join(r[2]);});
            if(mode==='ability'&&typeof myState!=='undefined'&&myState&&myState.me){
              h=oldAppAbilityHtml(h,myState.me.field,myState.me.mana.filter(function(m){return !m.manaTapped;}).length,P);
            }
          }
        }catch(e){}
        return orig.apply(this,arguments.length>1?[h,mode]:[h]);
      };
      wrapped._oldAppPatched=true;
      showModal=wrapped;
    }
    if(typeof renderDeckEditor==='function'){try{renderDeckEditor();}catch(e){}}
    return true;
  }catch(e){return false;}
}
// client.js はこのファイルより後に読まれるので、ページの読み込みが終わってから当てる
if(typeof window!=='undefined'&&typeof document!=='undefined'){
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',applyOldAppPatch); else applyOldAppPatch();
}

// 掲示板の「カードを添付」の一覧から、公開前のカードを取り除く(2026-12)。
// 配布済みアプリに同梱の board.js は CARD_DB をそのまま一覧にするので、公開スイッチが閉じているカードの名前・絵が見えてしまう。
// 一覧(#boardCardGrid)が描かれた時に、その場で外す。新しい board.js(v12〜)は自分で絞るので、ここでは何も起きない
function hideUnreleasedInBoardPicker(root){
  if(typeof isHiddenNewCard!=='function') return 0;
  var g=(root||document).getElementById('boardCardGrid'); if(!g) return 0;
  var cs=g.querySelectorAll('.board-cardcell[data-cid]'),n=0;
  for(var i=0;i<cs.length;i++){ if(isHiddenNewCard(cs[i].getAttribute('data-cid'))){ cs[i].parentNode.removeChild(cs[i]); n++; } }
  return n;
}
if(typeof window!=='undefined'&&typeof document!=='undefined'&&typeof MutationObserver!=='undefined'){
  try{
    var _startBoardPickerGuard=function(){ var p=document.getElementById('boardPanel')||document.body; if(!p) return; new MutationObserver(function(){ hideUnreleasedInBoardPicker(); }).observe(p,{childList:true,subtree:true}); };
    if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',_startBoardPickerGuard); else _startBoardPickerGuard();
  }catch(e){}
}

// Node.js用エクスポート（ブラウザでは無視される）
if(typeof module!=='undefined'&&module.exports){
  module.exports={OLD_APP_PATCH,oldAppAbilityHtml,CARD_DB,TOKEN_MONSTER,TOKEN_JK,TOKEN_V,TOKEN_V_ARTS,TOKEN_V_MINI_CSS,TOKEN_V_VIEWS,TOKEN_ZERATINE_CHILD,TOKEN_DAISUKE,TOKEN_KAWAUSO,TOKEN_SHARK,STARTER_DECKS,DECK_MAX_BEFORE_RELEASE,cardArt,makeCard,buildDeck,newUid};
}
