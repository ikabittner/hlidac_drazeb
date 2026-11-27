/** Slovník značek a modelů. Klíče jsou bez diakritiky a malými písmeny. */
export const MAKES: Record<string, { name: string; models: string[] }> = {
  skoda: { name: 'Škoda', models: ['fabia', 'octavia', 'oktavia', 'octavi', 'superb', 'roomster', 'yeti', 'karoq', 'kodiaq', 'kamiq', 'scala', 'rapid', 'felicia', 'favorit', 'citigo', 'enyaq', 'praktik', '135', '120', '105'] },
  volkswagen: { name: 'Volkswagen', models: ['golf', 'passat', 'polo', 'touran', 'tiguan', 'sharan', 'jetta', 'transporter', 'caddy', 'amarok', 'crafter', 'lt', 'multivan', 'caravelle', 'touareg', 'up', 'arteon', 't-roc', 'id.3', 'id.4', 'bora', 'fox', 'scirocco', 'beetle'] },
  vw: { name: 'Volkswagen', models: [] },
  audi: { name: 'Audi', models: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'q2', 'q3', 'q5', 'q7', 'q8', 'tt', 'e-tron'] },
  seat: { name: 'Seat', models: ['ibiza', 'leon', 'toledo', 'altea', 'alhambra', 'arona', 'ateca', 'tarraco', 'cordoba', 'mii'] },
  cupra: { name: 'Cupra', models: ['formentor', 'born', 'leon'] },
  ford: { name: 'Ford', models: ['focus', 'fiesta', 'mondeo', 'galaxy', 's-max', 'c-max', 'kuga', 'transit', 'ranger', 'fusion', 'ka', 'puma', 'tourneo', 'ecosport', 'escort'] },
  opel: { name: 'Opel', models: ['astra', 'corsa', 'insignia', 'vectra', 'zafira', 'meriva', 'mokka', 'vivaro', 'movano', 'combo', 'crossland', 'grandland', 'agila', 'signum'] },
  peugeot: { name: 'Peugeot', models: ['106', '107', '108', '206', '207', '208', '306', '307', '308', '406', '407', '508', '2008', '3008', '5008', 'partner', 'boxer', 'expert', 'rifter', 'bipper'] },
  citroen: { name: 'Citroën', models: ['berlingo', 'jumpy', 'jumper', 'c1', 'c2', 'c3', 'c4', 'c5', 'c8', 'xsara', 'picasso', 'nemo', 'spacetourer', 'ds3', 'ds4', 'ds5'] },
  renault: { name: 'Renault', models: ['megane', 'clio', 'laguna', 'scenic', 'kangoo', 'trafic', 'master', 'thalia', 'captur', 'kadjar', 'koleos', 'espace', 'twingo', 'fluence', 'talisman', 'zoe'] },
  dacia: { name: 'Dacia', models: ['logan', 'sandero', 'duster', 'dokker', 'lodgy', 'jogger', 'spring'] },
  hyundai: { name: 'Hyundai', models: ['i10', 'i20', 'i30', 'i40', 'ix20', 'ix35', 'tucson', 'santa', 'kona', 'getz', 'genesis', 'h1', 'h-1', 'accent', 'elantra'] },
  huyndai: { name: 'Hyundai', models: [] },
  kia: { name: 'Kia', models: ['ceed', "cee'd", 'rio', 'picanto', 'sportage', 'sorento', 'venga', 'carens', 'stonic', 'xceed', 'niro', 'soul', 'optima'] },
  toyota: { name: 'Toyota', models: ['yaris', 'corolla', 'auris', 'avensis', 'rav4', 'rav-4', 'aygo', 'hilux', 'land', 'proace', 'verso', 'c-hr', 'prius'] },
  honda: { name: 'Honda', models: ['jazz', 'civic', 'accord', 'cr-v', 'hr-v', 'fr-v'] },
  mazda: { name: 'Mazda', models: ['2', '3', '5', '6', 'cx-3', 'cx-5', 'cx-30', 'mx-5'] },
  nissan: { name: 'Nissan', models: ['qashqai', 'micra', 'note', 'juke', 'x-trail', 'murano', 'navara', 'primera', 'almera', 'leaf', 'pathfinder', 'patrol'] },
  mitsubishi: { name: 'Mitsubishi', models: ['outlander', 'lancer', 'colt', 'asx', 'pajero', 'l200', 'space'] },
  suzuki: { name: 'Suzuki', models: ['swift', 'vitara', 'sx4', 'ignis', 'jimny', 'samurai', 'baleno', 'splash', 'wagon'] },
  subaru: { name: 'Subaru', models: ['forester', 'outback', 'impreza', 'legacy', 'xv'] },
  bmw: { name: 'BMW', models: ['x1', 'x3', 'x5', 'x6', '1', '3', '5', '7'] },
  mercedes: { name: 'Mercedes-Benz', models: ['sprinter', 'vito', 'viano', 'citan', 'a', 'b', 'c', 'e', 's', 'ml', 'gl', 'glk', 'gla', 'glc', 'gle', 'cla', 'clk', 'vaneo', '203'] },
  volvo: { name: 'Volvo', models: ['v40', 'v50', 'v60', 'v70', 'v90', 's40', 's60', 's80', 's90', 'xc60', 'xc70', 'xc90', 'xc40'] },
  fiat: { name: 'Fiat', models: ['ducato', 'doblo', 'punto', 'panda', 'talento', 'scudo', 'fiorino', 'stilo', 'bravo', 'tipo', '500', 'qubo', 'freemont'] },
  'alfa romeo': { name: 'Alfa Romeo', models: ['159', '156', '147', 'giulietta', 'mito', 'giulia', 'stelvio'] },
  jeep: { name: 'Jeep', models: ['grand', 'cherokee', 'compass', 'renegade', 'wrangler'] },
  chevrolet: { name: 'Chevrolet', models: ['aveo', 'cruze', 'spark', 'captiva', 'lacetti', 'orlando'] },
  daewoo: { name: 'Daewoo', models: ['kalos', 'matiz', 'lanos', 'nubira'] },
  'land rover': { name: 'Land Rover', models: ['defender', 'discovery', 'freelander', 'range'] },
  'range rover': { name: 'Land Rover', models: [] },
  jaguar: { name: 'Jaguar', models: [] },
  mini: { name: 'Mini', models: [] },
  porsche: { name: 'Porsche', models: ['cayenne', 'macan', 'panamera', '911'] },
  tesla: { name: 'Tesla', models: ['model'] },
  lexus: { name: 'Lexus', models: [] },
  smart: { name: 'Smart', models: ['fortwo', 'forfour'] },
  saab: { name: 'Saab', models: [] },
  chrysler: { name: 'Chrysler', models: [] },
  dodge: { name: 'Dodge', models: [] },
  ssangyong: { name: 'SsangYong', models: [] },
  iveco: { name: 'Iveco', models: ['daily', 'stralis', 'trakker', 'eurocargo'] },
  lancia: { name: 'Lancia', models: [] },
  infiniti: { name: 'Infiniti', models: [] },
  mg: { name: 'MG', models: [] },
  byd: { name: 'BYD', models: [] },
  avia: { name: 'Avia', models: [] },
};

/** Modely, u kterých lze značku dovodit, když chybí („Octavia kombi“). */
export const MODEL_TO_MAKE: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  const ambiguous = new Set<string>();
  for (const [key, { models }] of Object.entries(MAKES)) {
    for (const m of models) {
      if (m.length < 4 || /^\d+$/.test(m)) continue; // krátké názvy jsou nejednoznačné
      if (out[m] && out[m] !== key) ambiguous.add(m);
      out[m] = key;
    }
  }
  for (const m of ambiguous) delete out[m];
  return out;
})();

/** Lehké užitkové modely (dodávky, pick-upy). */
export const VAN_MODELS = [
  'transporter', 'caddy', 'crafter', 'amarok', 'lt', 'multivan', 'caravelle',
  'ducato', 'doblo', 'talento', 'scudo', 'fiorino', 'transit', 'ranger', 'tourneo',
  'vito', 'sprinter', 'citan', 'viano', 'daily', 'jumpy', 'jumper', 'berlingo', 'nemo',
  'partner', 'boxer', 'expert', 'bipper', 'kangoo', 'trafic', 'master', 'vivaro', 'movano',
  'combo', 'hilux', 'proace', 'navara', 'l200', 'dokker', 'praktik',
];
