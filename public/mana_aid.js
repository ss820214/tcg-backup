// Playtest cards are bundled with the client. Nothing is written to the shared card collection.
const attack = (name, cost, rate, hpDelta) => ({
  name,
  cost,
  rate,
  hpDelta,
  spDelta: 0,
  range: 'front1',
});
const aid = (name, rate, range, manaAid, area = false) => ({
  name,
  cost: 1,
  rate,
  range,
  manaAid,
  hpDelta: 0,
  spDelta: 0,
  ...(area ? { addStatus: 'aoe' } : {}),
});
const unit = (id, name, type, cost, hp, sp, desc, actions, cardEffects = []) => ({
  id,
  name,
  type,
  attr: type,
  kind: 'unit',
  series: 'マナ支援',
  cost,
  hp,
  sp,
  desc,
  actions,
  cardEffects,
});
export const AID_CARDS = {
  aid_lamp: unit(
    'aid_lamp',
    '灯火の配達員',
    '光',
    2,
    20,
    20,
    '登場時、上下左右の味方全員の次の技を−1マナ。自分は対象外。',
    [attack('ランタン打ち', 2, 50, -20)],
    [
      {
        trigger: 'onEnter',
        type: 'manaAid',
        target: 'adjacentAllies',
        amount: 1,
        rate: 100,
        name: '灯りのおすそ分け',
      },
    ],
  ),
  aid_sprout: unit(
    'aid_sprout',
    '芽吹きの調律師',
    '草',
    2,
    20,
    20,
    '上下左右の味方1体の次の技を−2マナ。3マナ以上の大技に。',
    [aid('力の種', 85, 'front1+back1+side1', 2), attack('根っこパンチ', 1, 50, -10)],
  ),
  aid_baton: unit(
    'aid_baton',
    '追い風の指揮者',
    '風',
    3,
    30,
    20,
    '正面と左右の斜め前、計3マスの味方全員の次の技を−1マナ。',
    [aid('一斉奏法', 90, 'front1+lf1+rf1', 1, true), attack('音速タクト', 3, 55, -30)],
  ),
};
export const AID_TRIAL = {
  title: '【体験】マナ支援隊',
  deck: {
    aid_lamp: 4,
    aid_sprout: 4,
    aid_baton: 4,
    normal_arm: 4,
    rare_arm: 4,
    mamoru_kun: 4,
    kenkyuui: 4,
    s002: 2,
  },
};
export function aidText(act) {
  if (!act?.manaAid) return '';
  return (
    (act.addStatus === 'aoe' ? '範囲内の味方' : '味方1体') +
    'の次の技 −' +
    act.manaAid +
    'マナ（今ターン）'
  );
}
