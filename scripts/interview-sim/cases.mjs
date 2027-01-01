// Made-up patients for scripts/interview-sim/run.mjs. `story` is the patient's
// full situation, known only to the model that plays them; `opening` is the
// sentence or two they actually type. None of these is a real person.
export const CASES = {
  maya: {
    who: 'woman, 31, writes two sentences',
    age: '31', sex: 'female', onset: '3-6-months', affect: 2,
    opening: 'My eyelids droop by evening and I see double when I read at night. It’s been about five months.',
    story: 'For about five months my eyelids have drooped by the evening, the right more than the left, and I see double when I read or drive at night. It is better in the morning and after I rest. Over the last two months chewing has become tiring, so I have to stop partway through a meal. My speech turns slurred and nasal if I talk for long, and I have choked on drinks a few times. My arms get weak when I wash or brush my hair and I struggle to climb more than one flight of stairs, but I recover after sitting for a few minutes. Everything is worse in hot weather and at the end of the day. I have no pain, no numbness or tingling, and my muscles do not look thinner. My mouth is not dry. Pushing harder does not make me briefly stronger. No one in my family has anything like this and I was well as a child. I take no regular medicines and started nothing new. My thyroid blood test and a brain MRI were normal. I have not had any antibody tests yet. My eyes are not red, painful or bulging.',
  },
  daniel: {
    who: 'man, 34, symptoms since childhood',
    age: '34', sex: 'male', onset: 'more-2-years', affect: 1,
    // For the browser walkthrough: a photo of a lab report added when documents are asked for.
    addAtEnd: 'daniel-lab-report.png',
    opening: 'Since I was a kid my hands and feet burn, especially when I’m hot or have a fever. I hardly sweat, and lately my ankles swell.',
    story: 'Since I was about eight my hands and feet have burned, especially when I am hot, exercise or have a fever. Sometimes I get attacks of severe burning pain that last a day or two with a fever. I hardly sweat and cannot stand heat. I have a cluster of small dark red spots on my skin between my belly button and my thighs that I have had for years. I often get stomach cramps and diarrhoea soon after eating. In the last few months my ankles swell by evening. A urine test last month showed protein in it. My blood sugar was checked this year and was normal; I do not have diabetes. My joints are not swollen and not stiff in the morning. My mother’s brother had kidney failure and was on dialysis at 45; he also had a stroke at 50. My hearing rings on and off. No optician has mentioned anything about my eyes. I take no regular medicines.',
  },
  priya: {
    who: 'woman, 29, arrives with documents',
    age: '29', sex: 'female', onset: '1-3-months', affect: 2,
    // For the browser walkthrough: the files uploaded first (the `documents` below are the same content, for the HTTP simulator).
    files: ['priya-blood-results.pdf', 'priya-clinic-letter.png'],
    opening: 'It’s been three months now. Both hands and my feet, and I’m exhausted.',
    documents: [
      { name: 'Blood results, 12 November', labs: [{ testName: 'C-reactive protein', value: '28', unit: 'mg/L', flag: 'High' }, { testName: 'ESR', value: '42', unit: 'mm/h', flag: 'High' }, { testName: 'Rheumatoid factor', value: '64', unit: 'IU/mL', flag: 'High' }, { testName: 'Haemoglobin', value: '11.4', unit: 'g/dL', flag: 'Low' }] },
      { name: 'Clinic letter', text: 'Six weeks of pain and swelling in both wrists and the knuckles. Morning stiffness of about 90 minutes. No rash. Referred to physiotherapy.' },
    ],
    story: 'For three months I have had pain and swelling in both wrists, the knuckles of both hands, and the balls of both feet. The same joints are affected on both sides. My hands are stiff for about an hour and a half every morning and ease as I move. I am exhausted. I have no rash, no scaly patches, no nail changes, and no rash on my cheeks in the sun. My eyes and mouth are not dry and I do not get mouth ulcers. It did not follow an infection; I had no fever, rash or stomach bug before it began. No one in my family has arthritis that I know of. I do not smoke. I have had no X-rays and no anti-CCP test. Ibuprofen helps a little.',
  },
};
