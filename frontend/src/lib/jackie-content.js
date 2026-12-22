// The words of the "Meet Jackie" page (views/Jackie.jsx). One long piece of copy, so it lives here
// as a whole instead of as t() keys: Portuguese for the Portuguese languages, English for the rest.
// Client photos and the video are not in this public repository: they are read from the site.

export const SITE = 'https://jackiesouto.com'
export const VIDEO_ID = '6vgt39k44z'
export const VIDEO_SRC = `https://fast.wistia.net/embed/iframe/${VIDEO_ID}?doNotTrack=true&autoPlay=true&playsinline=true`
export const CONTACT = 'mailto:help@jackiesouto.com'

const photo = n => `${SITE}/review/before-after-${n}.jpg`

const en = {
  back: 'Back',
  eyebrow: 'The coach behind jFit',
  hook: 'You are not lazy. You are guessing.',
  sub: 'Which weight today? How many reps? Did last week even count? Press play, then meet the coach behind the plan.',
  play: 'Watch the video',
  storyTitle: 'Effort is rarely the problem',
  story: [
    'You show up. You sweat. A month later the bar is the same, the mirror is the same, and it feels like the problem is you.',
    'It usually is not. Without a written plan and a record of every set, each workout starts from zero.',
    'Dr. Jackie Souto has spent more than 20 years coaching people out of that loop. The idea is simple: follow a plan, write down what you did, and let that decide what comes next.',
    'jFit keeps that record in your pocket. It logs every set, suggests your next weight from what you actually lifted, and shows your progress over time.',
  ],
  reviewsTitle: 'What her clients say',
  reviews: [
    { img: photo(1), stat: '12 kg lighter', quote: 'Lost 12kg in 14 weeks. More energy and clothes that actually fit.', name: 'Sarah, Auckland' },
    { img: photo(2), stat: '8 sessions', quote: 'Back pain gone in 8 sessions. I can train without fear again.', name: 'Mark, Wellington' },
    { img: photo(3), stat: 'New personal best', quote: 'Smashed my plateau and hit a personal best. The plan just works.', name: 'Emma, Christchurch' },
  ],
  disclaimer: 'Individual experiences. Results vary from person to person. This is not medical advice.',
  aboutTitle: 'About Jackie',
  about: 'Dr. Jackie Souto is a nutritionist and fitness coach with a Doctor of Pharmacy degree. She has competed at national level and mentored world champion athlete Miguel Oliveira.',
  facts: [['20+', 'years of experience'], ['1,200+', 'client stories'], ['National', 'champion']],
  credentials: ['Doctor of Pharmacy (Pharm.D.) and Nutritional Sciences', 'Certified Sports Nutritionist (CISSN)', 'NASM Certified Personal Trainer and Strength and Conditioning Specialist'],
  closeTitle: 'Your next workout can be the first one that counts',
  close: 'Log it today. Next week you will know exactly what to beat.',
  cta: 'Talk to Jackie',
}

const pt = {
  back: 'Voltar',
  eyebrow: 'A treinadora por trás do jFit',
  hook: 'Você não é preguiçoso. Está treinando no chute.',
  sub: 'Que peso hoje? Quantas repetições? A semana passada valeu de alguma coisa? Aperte o play e depois conheça a treinadora por trás do plano.',
  play: 'Ver o vídeo',
  storyTitle: 'Raramente o problema é esforço',
  story: [
    'Você aparece. Você sua. Um mês depois a barra é a mesma, o espelho é o mesmo, e parece que o problema é você.',
    'Quase nunca é. Sem um plano escrito e um registro de cada série, todo treino começa do zero.',
    'A Dra. Jackie Souto passou mais de 20 anos tirando pessoas desse ciclo. A ideia é simples: siga um plano, anote o que você fez e deixe isso decidir o próximo passo.',
    'O jFit guarda esse registro no seu bolso. Ele anota cada série, sugere o próximo peso a partir do que você realmente levantou e mostra a sua evolução.',
  ],
  reviewsTitle: 'O que dizem os clientes dela',
  reviews: [
    { img: photo(1), stat: '12 kg a menos', quote: 'Perdi 12 kg em 14 semanas. Mais energia e roupas que realmente servem.', name: 'Sarah, Auckland' },
    { img: photo(2), stat: '8 sessões', quote: 'A dor nas costas sumiu em 8 sessões. Voltei a treinar sem medo.', name: 'Mark, Wellington' },
    { img: photo(3), stat: 'Novo recorde pessoal', quote: 'Saí do platô e bati meu recorde. O plano simplesmente funciona.', name: 'Emma, Christchurch' },
  ],
  disclaimer: 'Experiências individuais. Os resultados variam de pessoa para pessoa. Isto não é aconselhamento médico.',
  aboutTitle: 'Sobre a Jackie',
  about: 'A Dra. Jackie Souto é nutricionista e treinadora, com doutorado em Farmácia. Competiu em nível nacional e foi mentora do atleta campeão mundial Miguel Oliveira.',
  facts: [['20+', 'anos de experiência'], ['1.200+', 'histórias de clientes'], ['Campeã', 'nacional']],
  credentials: ['Doutorado em Farmácia (Pharm.D.) e Ciências da Nutrição', 'Nutricionista Esportiva Certificada (CISSN)', 'Personal Trainer NASM e Especialista em Força e Condicionamento'],
  closeTitle: 'O seu próximo treino pode ser o primeiro que conta',
  close: 'Anote hoje. Na semana que vem você sabe exatamente o que superar.',
  cta: 'Falar com a Jackie',
}

export const jackieContent = lang => (String(lang).startsWith('pt') ? pt : en)
