// トレーニングの「動かない相手」。番が来たら何もせずに返し、割り込み・ブロック・蘇生もしない。
// 返事をしないと先に進めない質問(手札を1枚選んで捨てる等)だけは AIPlayer の選び方を借りる
const AIPlayer = require('./AIPlayer');

class DummyPlayer extends AIPlayer {
  doMainPhase() { if (!this._stopped && this.isReady()) this.send('endTurn'); }
  handleChain() { this.respond({ action: 'pass' }); }
  handleBlock() { this.respond({ assignments: {} }); }
  handlePrompt(type, data) {
    if (this._stopped) return;
    if (type === 'regen_confirm') { this.respond({ accept: false }); return; }
    super.handlePrompt(type, data);
  }
}
module.exports = DummyPlayer;
