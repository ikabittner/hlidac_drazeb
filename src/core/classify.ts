import { fold } from '../util/text.js';
import { MAKES, MODEL_TO_MAKE, VAN_MODELS } from './vocab.js';

export type Kind = 'osobni' | 'uzitkove' | 'jine_vozidlo' | 'ostatni';

export interface Classification {
  kind: Kind;
  isBulk: boolean;
  /** Auto je nabízené na náhradní díly. */
  forParts: boolean;
  reason: string;
}

const PARTS =
  /(svetlomet|airbag|pneumatik|stresni nosic|disky na|^disky|\bdisky\b|alu ?kola|^nd\b|^soubor (nahradnich|ruznych) dil|^nahradni dil|hever|zvedak|kabel|kompresor|naradi|autodiln|tazne zarizeni$|autobateri|autosedack|movite veci:)/;
const OTHER_VEHICLE =
  /(zeleznic|cisternov|motocykl|skutr|moped|ctyrkolk|4kolk|kolobezk|elektrokol|jizdni kolo|(?<![0-9ivx]\. )\bkolo\b|velorex|jawa|pionyr|minicross|prives|navesn|\bnaves\b|clun|\blod\b|traktor|nakladac|zetor|jerab|bagr|vysokozdviz|tatra|scania|stralis|trakker|kamaz|zametac|sypac|nosic kontejner|cisterna|\breform\b|vozik|tricykl|obytny|karavan|autobus|\bman tg|eurocargo|\bn3\b|odtahov|hasicsk|letadl|snezn)/;
const PASSENGER = /(osobni|\boa\b|os\. ?automobil|os\. ?vuz)/;
const COMMERCIAL = /(nakladni|nakl\.|uzitkov|skrinov|valnik|dodavk|chladirensk|izotermn|sanitni|\bn1\b|pick-?up|dvojkabin)/;
const BULK =
  /(soubor vozidel|soubor .{0,20}\d+ ?x|\d+ ?x [a-z]|\b\d+ ?ks\b|odprodej souboru|\b\d+ (motorovych |osobnich )?(vozidel|automobilu)\b|dopravnich prostredku)/;

const vinRe = /\b[A-HJ-NPR-Z0-9]{17}\b/g;

function findMake(t: string): string | null {
  const words = Object.keys(MAKES).sort((a, b) => b.length - a.length);
  for (const w of words) if (new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(t)) return w;
  for (const [model, make] of Object.entries(MODEL_TO_MAKE)) if (new RegExp(`(^|[^a-z])${model}([^a-z]|$)`).test(t)) return make;
  return null;
}

/**
 * Zatřídí položku podle názvu, případně začátku popisu.
 * Hromadné položky označí, ale nerozděluje.
 */
export function classify(title: string, description = ''): Classification {
  const t = fold(title);
  const d = fold(description.slice(0, 600));
  const vins = new Set((description.toUpperCase().match(vinRe) ?? []).filter((v) => /\d/.test(v) && /[A-Z]/.test(v)));
  const isBulk = BULK.test(t) || vins.size >= 2 || /(soubor vozidel|predmetem .{0,40} je soubor)/.test(d);
  const forParts = /na nahradni dily|na nd\b|na dily/.test(t) || /(prodava se|urceno|vhodne) na nahradni dily/.test(d);

  const decide = (s: string, where: string): Classification | null => {
    if (PARTS.test(s) && !/na nahradni dily/.test(s)) return { kind: 'ostatni', isBulk, forParts, reason: `${where}: díly nebo příslušenství` };
    if (OTHER_VEHICLE.test(s)) return { kind: 'jine_vozidlo', isBulk, forParts, reason: `${where}: jiný druh vozidla (${s.match(OTHER_VEHICLE)![0]})` };
    if (PASSENGER.test(s)) return { kind: 'osobni', isBulk, forParts, reason: `${where}: osobní automobil` };
    if (COMMERCIAL.test(s)) return { kind: 'uzitkove', isBulk, forParts, reason: `${where}: nákladní/užitkové (${s.match(COMMERCIAL)![0]})` };
    const make = findMake(s);
    if (make) {
      const isVan = VAN_MODELS.some((m) => new RegExp(`(^|[^a-z])${m}([^a-z]|$)`).test(s)) || make === 'avia';
      if (make === 'iveco' && !/daily/.test(s)) return { kind: 'jine_vozidlo', isBulk, forParts, reason: `${where}: těžké nákladní (Iveco)` };
      return { kind: isVan ? 'uzitkove' : 'osobni', isBulk, forParts, reason: `${where}: značka ${MAKES[make].name}${isVan ? ', užitkový model' : ''}` };
    }
    if (/(automobil|motorove vozidlo|\bauto\b|vozidl)/.test(s)) return { kind: 'osobni', isBulk, forParts, reason: `${where}: obecně automobil, bez značky` };
    return null;
  };

  return decide(t, 'název') ?? decide(d, 'popis') ?? { kind: 'ostatni', isBulk, forParts, reason: 'nic nenasvědčuje autu' };
}

export { findMake };
