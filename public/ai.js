// AI Lab: students teach Bolt to tell things apart by giving it labelled examples, then test it.
// Bolt "learns" with nearest-neighbour matching: a new thing gets the label of the most similar example.
// Each item has a few simple features (numbers between 0 and 1), e.g. [colour, shape].
(function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const L = (o) => (o && typeof o === "object" ? o[window.I18N.lang] || o.en : o);
  const it = (e, k, f, tint, c) => ({ e, k, f, tint, c });
  const say = (e, k, en, ar) => ({ e, k, t: { en, ar } }); // a statement to judge (mode "judge")

  // colour scale used in features: red 0, orange .25, yellow .45, green .75, brown .9
  window.AI_LEVELS = [
    {
      id: "a1", mode: "label", need: 1,
      title: { en: "Fruit Sorter", ar: "مُصنِّف الفواكه" },
      story: { en: "Bolt has never seen fruit! Teach him: press the basket under a fruit to show which kind it is. Then press Test to see if Bolt learned.",
        ar: "بولت لم يرَ الفواكه من قبل! علِّمه: اضغط على السلة تحت كل فاكهة لتريه نوعها. ثم اضغط اختبار لترى هل تعلَّم." },
      tip: { en: "Bolt needs at least one example of each fruit before he can tell them apart.", ar: "يحتاج بولت إلى مثال واحد على الأقل من كل فاكهة قبل أن يميّز بينهما." },
      classes: [{ k: "apple", e: "🍎", n: { en: "Apple", ar: "تفاحة" } }, { k: "banana", e: "🍌", n: { en: "Banana", ar: "موزة" } }],
      pool: [it("🍎", "apple", [0, 0]), it("🍌", "banana", [0.45, 1]), it("🍎", "apple", [0.05, 0.1]), it("🍌", "banana", [0.5, 0.95])],
      test: [it("🍌", "banana", [0.48, 0.9]), it("🍎", "apple", [0.02, 0.05]), it("🍎", "apple", [0.08, 0]), it("🍌", "banana", [0.42, 1])],
    },
    {
      id: "a2", mode: "label", need: 0.85,
      title: { en: "More Examples", ar: "أمثلة أكثر" },
      story: { en: "Cats and dogs come in many shapes and colours. One example is not enough! Teach Bolt with different kinds so he can recognise new animals.",
        ar: "القطط والكلاب لها أشكال وألوان كثيرة. مثال واحد لا يكفي! علِّم بولت أنواعاً مختلفة ليتعرف على حيوانات جديدة." },
      tip: { en: "Bolt is confused by animals that look different from your examples. Teach him more kinds: big, small, light and dark.",
        ar: "يرتبك بولت أمام الحيوانات التي تختلف عن أمثلتك. علِّمه أنواعاً أكثر: كبيرة وصغيرة، فاتحة وداكنة." },
      // features: [pointy ears, size, darkness]
      classes: [{ k: "cat", e: "🐱", n: { en: "Cat", ar: "قطة" } }, { k: "dog", e: "🐶", n: { en: "Dog", ar: "كلب" } }],
      pool: [it("🐱", "cat", [0.9, 0.2, 0.2]), it("🐶", "dog", [0.3, 0.5, 0.3]), it("🐈", "cat", [0.85, 0.35, 0.5]), it("🐕", "dog", [0.8, 0.2, 0.45], "saturate(0.6)"),
        it("🐈‍⬛", "cat", [0.9, 0.3, 1]), it("🐩", "dog", [0.1, 0.4, 0.1]), it("🦮", "dog", [0.5, 0.95, 0.5]), it("🐈", "cat", [0.75, 0.6, 0.6], "grayscale(1) brightness(1.3)")],
      test: [it("🐈‍⬛", "cat", [0.9, 0.35, 0.95]), it("🐕", "dog", [0.82, 0.22, 0.5], "saturate(0.6)"), it("🐩", "dog", [0.15, 0.45, 0.1]), it("🐱", "cat", [0.88, 0.2, 0.25]),
        it("🦮", "dog", [0.45, 0.9, 0.55]), it("🐈", "cat", [0.75, 0.55, 0.65], "grayscale(1) brightness(1.3)"), it("🐶", "dog", [0.3, 0.55, 0.3])],
    },
    {
      id: "a3", mode: "label", need: 1,
      title: { en: "Fair Data", ar: "بيانات عادلة" },
      story: { en: "Someone already trained Bolt, but only with RED apples. Press Test and see what happens with green apples. Then fix it!",
        ar: "درَّب أحدهم بولت من قبل، لكن على تفاح أحمر فقط. اضغط اختبار وانظر ماذا يحدث مع التفاح الأخضر. ثم أصلح الأمر!" },
      tip: { en: "Bolt thinks green apples are lemons because he never saw a green apple. Data must include ALL kinds of apples. Add green apples to the apple basket.",
        ar: "يظن بولت أن التفاح الأخضر ليمون لأنه لم يرَ تفاحاً أخضر أبداً. يجب أن تشمل البيانات كل أنواع التفاح. أضف تفاحاً أخضر إلى سلة التفاح." },
      // features: [colour, roundness]
      classes: [{ k: "apple", e: "🍎", n: { en: "Apple", ar: "تفاحة" } }, { k: "lemon", e: "🍋", n: { en: "Lemon", ar: "ليمونة" } }],
      preset: [it("🍎", "apple", [0, 1]), it("🍎", "apple", [0.05, 0.95]), it("🍎", "apple", [0.02, 1]), it("🍋", "lemon", [0.5, 0.7]), it("🍋", "lemon", [0.45, 0.75])],
      pool: [it("🍏", "apple", [0.75, 1]), it("🍋", "lemon", [0.48, 0.7]), it("🍏", "apple", [0.7, 0.95]), it("🍎", "apple", [0.03, 0.98])],
      test: [it("🍎", "apple", [0.04, 1]), it("🍏", "apple", [0.78, 0.98]), it("🍋", "lemon", [0.47, 0.72]), it("🍏", "apple", [0.72, 1]), it("🍋", "lemon", [0.52, 0.68])],
    },
    {
      id: "a4", mode: "label", need: 1,
      title: { en: "Safe or Danger?", ar: "آمن أم خطر؟" },
      story: { en: "Bolt wants to explore new lands. Teach him which ground is safe to walk on and which is dangerous, so he can decide by himself.",
        ar: "يريد بولت أن يستكشف أراضي جديدة. علِّمه أي أرض آمنة للمشي وأيها خطرة، ليقرر بنفسه." },
      tip: { en: "Hot things and deep water are dangerous for Bolt. Make sure he has seen examples of both.",
        ar: "الأشياء الساخنة والماء العميق خطرة على بولت. تأكد أنه رأى أمثلة على كليهما." },
      // features: [hot, wet, soft]
      classes: [{ k: "safe", e: "✅", n: { en: "Safe", ar: "آمن" } }, { k: "danger", e: "⚠️", n: { en: "Danger", ar: "خطر" } }],
      pool: [it("🌿", "safe", [0.2, 0.2, 0.3]), it("🌊", "danger", [0.1, 1, 0.9]), it("🔥", "danger", [1, 0, 0.5]), it("🏖️", "safe", [0.4, 0.1, 0.5]),
        it("🪨", "safe", [0.25, 0, 0]), it("💧", "danger", [0.1, 0.95, 1])],
      test: [it("🌋", "danger", [0.95, 0.05, 0.4]), it("🌾", "safe", [0.3, 0.15, 0.35]), it("🏝️", "safe", [0.45, 0.2, 0.45]), it("🌊", "danger", [0.05, 0.98, 0.95]), it("⛰️", "safe", [0.2, 0.05, 0.05])],
    },
    {
      id: "a5", mode: "fix", need: 1,
      title: { en: "Fix the Mistakes", ar: "أصلِح الأخطاء" },
      story: { en: "Oops! Someone put some fruit in the WRONG basket. Bolt learned the mistakes too. Tap a wrong example to move it to the right basket, then test again.",
        ar: "أوه! وضع أحدهم بعض الفواكه في السلة الخطأ. وبولت تعلَّم الأخطاء أيضاً. اضغط على المثال الخطأ لتنقله إلى السلة الصحيحة، ثم اختبر من جديد." },
      tip: { en: "Look carefully at each basket. Is every example really in its own basket? Wrong data teaches wrong answers.",
        ar: "انظر بعناية إلى كل سلة. هل كل مثال في سلته الصحيحة فعلاً؟ البيانات الخاطئة تعلِّم أجوبة خاطئة." },
      classes: [{ k: "grape", e: "🍇", n: { en: "Grapes", ar: "عنب" } }, { k: "orange", e: "🍊", n: { en: "Orange", ar: "برتقالة" } }],
      // features: [colour (purple 0 / orange 1), bunch]
      preset: [it("🍇", "grape", [0.05, 1]), it("🍊", "grape", [0.95, 0.05]), it("🍇", "grape", [0, 0.95]), it("🍊", "orange", [1, 0]), it("🍇", "orange", [0.1, 0.9]), it("🍊", "orange", [0.9, 0.1])],
      pool: [],
      test: [it("🍇", "grape", [0.08, 0.98]), it("🍊", "orange", [0.97, 0.02]), it("🍇", "grape", [0.02, 0.9]), it("🍊", "orange", [0.92, 0.08])],
    },

    {
      id: "a6", mode: "judge", need: 1,
      title: { en: "Check the Facts", ar: "تحقّق من الحقائق" },
      story: { en: "Bolt asked an AI helper to write facts for his animal book. AI helpers sound very sure, even when they are wrong! Check each fact: true or wrong?",
        ar: "طلب بولت من مساعد ذكاء اصطناعي أن يكتب حقائق لكتاب الحيوانات. المساعد يبدو واثقاً جداً حتى عندما يخطئ! افحص كل حقيقة: صحيحة أم خاطئة؟" },
      tip: { en: "Think about what you learned in school, or check a trusted book. Never copy an AI answer without checking it.",
        ar: "فكّر فيما تعلمته في المدرسة، أو راجع كتاباً موثوقاً. لا تنقل جواب الذكاء الاصطناعي أبداً دون التحقق منه." },
      classes: [{ k: "true", e: "✅", n: { en: "True", ar: "صحيح" } }, { k: "wrong", e: "❌", n: { en: "Wrong", ar: "خطأ" } }],
      items: [say("🕷️", "true", "A spider has 8 legs.", "للعنكبوت ٨ أرجل."), say("🐧", "wrong", "Penguins fly south every winter.", "البطاريق تطير جنوباً كل شتاء."),
        say("🧊", "true", "Water turns into ice when it gets very cold.", "يتحول الماء إلى جليد عندما يبرد كثيراً."), say("📅", "wrong", "A week has 8 days.", "في الأسبوع ٨ أيام."),
        say("☀️", "wrong", "The Sun goes around the Earth.", "الشمس تدور حول الأرض."), say("🐋", "true", "Whales breathe air.", "الحيتان تتنفس الهواء.")],
    },
    {
      id: "a7", mode: "judge", need: 1,
      title: { en: "Real or AI-made?", ar: "حقيقي أم صنعه الذكاء الاصطناعي؟" },
      story: { en: "AI can make pictures and videos that look real. Detective Bolt looks for clues. Which ones look real, and which could be AI-made and need checking?",
        ar: "الذكاء الاصطناعي يستطيع صنع صور وفيديوهات تبدو حقيقية. المحقق بولت يبحث عن أدلة. أيها يبدو حقيقياً، وأيها قد يكون من صنع الذكاء الاصطناعي ويحتاج إلى تحقق؟" },
      tip: { en: "Clues: strange hands or extra legs, something impossible, a surprising message from an unknown account. Real news is reported by several trusted sources.",
        ar: "الأدلة: أيدٍ غريبة أو أرجل زائدة، شيء مستحيل، رسالة مفاجئة من حساب مجهول. الأخبار الحقيقية تنشرها عدة مصادر موثوقة." },
      classes: [{ k: "real", e: "📷", n: { en: "Looks real", ar: "يبدو حقيقياً" } }, { k: "check", e: "🔍", n: { en: "Could be AI: check!", ar: "قد يكون ذكاءً اصطناعياً: تحقّق!" } }],
      items: [say("🐈", "check", "A photo of a cat with six legs sitting on a sofa.", "صورة قطة بستّ أرجل تجلس على أريكة."),
        say("🏫", "real", "Your teacher's photo of your class on sports day, on the school website.", "صورة معلمك لصفّك في يوم الرياضة على موقع المدرسة."),
        say("⚽", "check", "A video of a famous footballer saying your school won a free trip, posted by an account nobody knows.", "فيديو للاعب كرة مشهور يقول إن مدرستك ربحت رحلة مجانية، نشره حساب لا يعرفه أحد."),
        say("✋", "check", "A picture of a girl waving with seven fingers on one hand.", "صورة فتاة تلوّح بيد فيها سبعة أصابع."),
        say("📰", "real", "A storm report that appears on several trusted news websites.", "خبر عن عاصفة يظهر في عدة مواقع أخبار موثوقة."),
        say("🐘", "check", "A photo of an elephant flying over the city like a bird.", "صورة فيل يطير فوق المدينة مثل الطائر.")],
    },
    {
      id: "a8", mode: "judge", need: 1,
      title: { en: "Keep It Private", ar: "حافظ على خصوصيتك" },
      story: { en: "Bolt is chatting with an AI helper. Some things are fine to share, but private information must stay private. What is OK to type?",
        ar: "بولت يتحدث مع مساعد ذكاء اصطناعي. بعض الأشياء لا بأس بمشاركتها، لكن المعلومات الخاصة يجب أن تبقى خاصة. ماذا يمكن أن يكتب؟" },
      tip: { en: "Private: anything that tells someone who you are, where you live or how to get into your accounts, and other people's information too.",
        ar: "الخاص: كل ما يخبر الآخرين من أنت، أو أين تسكن، أو كيف يدخلون إلى حساباتك، وكذلك معلومات الآخرين." },
      classes: [{ k: "ok", e: "👍", n: { en: "OK to share", ar: "لا بأس بمشاركته" } }, { k: "private", e: "🔒", n: { en: "Keep private", ar: "احتفظ به خاصاً" } }],
      items: [say("🎨", "ok", "My favourite colour is blue.", "لوني المفضل هو الأزرق."), say("🏠", "private", "My home address.", "عنوان بيتي."),
        say("🔑", "private", "My password.", "كلمة المرور الخاصة بي."), say("🐉", "ok", "An idea for a story about a friendly dragon.", "فكرة لقصة عن تنين لطيف."),
        say("📱", "private", "My friend's phone number.", "رقم هاتف صديقي."), say("🧾", "private", "My full name and the name of my school.", "اسمي الكامل واسم مدرستي.")],
    },
    {
      id: "a9", mode: "label", need: 1,
      title: { en: "Ready to Harvest?", ar: "هل حان وقت الحصاد؟" },
      story: { en: "Bolt's farm robot must pick tomatoes at the right time. Teach it with good data: which tomatoes are ripe, and which need more time?",
        ar: "روبوت المزرعة يجب أن يقطف الطماطم في الوقت المناسب. علِّمه ببيانات جيدة: أي الطماطم ناضجة، وأيها تحتاج إلى وقت أطول؟" },
      tip: { en: "The robot looks at colour and size. Give it ripe AND unripe examples, including the half-ripe orange ones.",
        ar: "الروبوت ينظر إلى اللون والحجم. أعطه أمثلة ناضجة وغير ناضجة، ومنها البرتقالية نصف الناضجة." },
      // features: [redness, size]
      classes: [{ k: "ripe", e: "🧺", n: { en: "Pick now", ar: "اقطفها الآن" } }, { k: "wait", e: "⏳", n: { en: "Wait", ar: "انتظر" } }],
      pool: [it("🍅", "ripe", [0.75, 0.7]), it("🍅", "wait", [0, 0.3], "hue-rotate(90deg)"), it("🍅", "wait", [0.45, 0.6], "hue-rotate(30deg)"),
        it("🍅", "ripe", [0.9, 0.8]), it("🍅", "wait", [0.15, 0.7], "hue-rotate(80deg)"), it("🍅", "ripe", [0.95, 1])],
      test: [it("🍅", "ripe", [0.97, 0.85]), it("🍅", "wait", [0.12, 0.55], "hue-rotate(85deg)"), it("🍅", "wait", [0.4, 0.65], "hue-rotate(35deg)"),
        it("🍅", "ripe", [0.88, 0.95]), it("🍅", "wait", [0.2, 0.8], "hue-rotate(75deg)")],
    },
    {
      id: "a10", mode: "label", need: 1,
      title: { en: "Fire Watch", ar: "مراقبة الحرائق" },
      story: { en: "AI can help people! Sensors in the forest send temperature and dryness. Teach Bolt which readings mean fire danger, so rangers can act early.",
        ar: "الذكاء الاصطناعي يستطيع أن يساعد الناس! حساسات في الغابة ترسل الحرارة والجفاف. علِّم بولت أي القراءات تعني خطر حريق، ليتصرف الحراس مبكراً." },
      tip: { en: "Hot AND dry means danger. Make sure Bolt sees safe readings and danger readings, including a hot day after rain.",
        ar: "الحرارة مع الجفاف تعني الخطر. تأكد أن بولت يرى قراءات آمنة وقراءات خطرة، ومنها يوم حار بعد المطر." },
      // features: [heat, dryness]
      classes: [{ k: "safe", e: "🌲", n: { en: "Safe", ar: "آمن" } }, { k: "danger", e: "🔥", n: { en: "Fire danger", ar: "خطر حريق" } }],
      pool: [it("🌡️", "safe", [0.2, 0.2], "", "18° · wet"), it("🌡️", "danger", [0.95, 0.6], "", "41° · dry"), it("🌡️", "safe", [0.85, 0.15], "", "35° · after rain"),
        it("🌡️", "danger", [0.75, 0.95], "", "33° · very dry"), it("🌡️", "safe", [0.3, 0.6], "", "20° · dry")],
      test: [it("🌡️", "danger", [0.9, 0.85], "", "39° · dry"), it("🌡️", "safe", [0.15, 0.3], "", "16° · wet"), it("🌡️", "safe", [0.8, 0.2], "", "34° · after rain"),
        it("🌡️", "danger", [0.8, 0.98], "", "35° · very dry"), it("🌡️", "safe", [0.35, 0.55], "", "21° · dry")],
    },
  ];

  const UI = {
    en: { test: "🤖 Test Bolt", close: "✕", teach: "Bolt's examples", pool: "Show Bolt these", tests: "New things Bolt has never seen", empty: "No examples yet",
      noData: "Teach Bolt at least one example of each kind first!", score: "Bolt got {a} of {b} right ({p}%).", pass: "Great teaching! Bolt learned it. 🎉", finish: "Finish ▶",
      again: "Not quite yet.", tapFix: "Tap an example to move it to the other basket.", thinking: "Bolt is thinking…", reset: "Start over", lesson: "What you learned" },
    ar: { test: "🤖 اختبر بولت", close: "✕", teach: "أمثلة بولت", pool: "اعرض على بولت", tests: "أشياء جديدة لم يرها بولت من قبل", empty: "لا توجد أمثلة بعد",
      noData: "علِّم بولت مثالاً واحداً على الأقل من كل نوع أولاً!", score: "أجاب بولت إجابة صحيحة عن {a} من {b} ({p}%).", pass: "تعليم رائع! تعلَّم بولت. 🎉", finish: "إنهاء ◀",
      again: "ليس بعد.", tapFix: "اضغط على مثال لتنقله إلى السلة الأخرى.", thinking: "بولت يفكر…", reset: "ابدأ من جديد", lesson: "ماذا تعلمت" },
  };
  const LESSON = {
    a1: { en: "AI learns from examples. Each example has a label (the right answer).", ar: "الذكاء الاصطناعي يتعلم من الأمثلة. لكل مثال تسمية (الجواب الصحيح)." },
    a2: { en: "More, and more different, examples help AI recognise things it has never seen.", ar: "الأمثلة الأكثر والأكثر تنوعاً تساعد الذكاء الاصطناعي على التعرف على أشياء لم يرها من قبل." },
    a3: { en: "If the data leaves some kinds out, the AI is unfair to them. This is called bias.", ar: "إذا أهملت البيانات بعض الأنواع، يصبح الذكاء الاصطناعي غير عادل معها. هذا يسمى التحيّز." },
    a4: { en: "A trained AI can make its own decisions about new things, but only as well as it was taught.", ar: "الذكاء الاصطناعي المدرَّب يتخذ قراراته بنفسه في أشياء جديدة، لكن بقدر جودة تعليمه فقط." },
    a5: { en: "Wrong labels teach wrong answers. People must check the data an AI learns from.", ar: "التسميات الخاطئة تعلِّم أجوبة خاطئة. يجب على الناس التحقق من البيانات التي يتعلم منها الذكاء الاصطناعي." },
    a6: { en: "AI can be wrong while sounding sure. A person must always check what AI says.", ar: "الذكاء الاصطناعي قد يخطئ وهو يبدو واثقاً. يجب أن يتحقق الإنسان دائماً مما يقوله." },
    a7: { en: "AI can make fake pictures and videos. Look for clues and check trusted sources before you believe or share.", ar: "الذكاء الاصطناعي يصنع صوراً وفيديوهات مزيفة. ابحث عن الأدلة وراجع المصادر الموثوقة قبل أن تصدّق أو تشارك." },
    a8: { en: "Never give an AI or a website your private information, or anyone else's.", ar: "لا تعطِ الذكاء الاصطناعي أو أي موقع معلوماتك الخاصة أو معلومات غيرك أبداً." },
    a9: { en: "Good data gives good results: the robot picks at the right time only if its examples are right and complete.", ar: "البيانات الجيدة تعطي نتائج جيدة: يقطف الروبوت في الوقت المناسب فقط إذا كانت أمثلته صحيحة وكاملة." },
    a10: { en: "AI can help people, like warning about forest fires early, when it is trained with good data.", ar: "الذكاء الاصطناعي يستطيع أن يساعد الناس، مثل التحذير المبكر من حرائق الغابات، عندما يُدرَّب ببيانات جيدة." },
  };
  const u = (k, v) => { let s = UI[window.I18N.lang]?.[k] || UI.en[k]; if (v) for (const x in v) s = s.split("{" + x + "}").join(v[x]); return s; };

  function predict(train, f) {
    let best = null, bd = Infinity;
    for (const ex of train) { const d = ex.f.reduce((s, v, i) => s + (v - f[i]) ** 2, 0); if (d < bd) { bd = d; best = ex; } }
    return best?.label;
  }
  const card = (x, extra = "") => `<span class="ai-card" ${extra}><span style="${x.tint ? `filter:${x.tint}` : ""}">${x.e}</span>${x.c ? `<small class="ai-cap" dir="ltr">${esc(x.c)}</small>` : ""}</span>`;
  const UIJ = { en: { check: "✔ Check my answers", jscore: "You got {a} of {b} right.", jpass: "Well done, detective! 🎉" }, ar: { check: "✔ صحّح إجاباتي", jscore: "أجبت إجابة صحيحة عن {a} من {b}.", jpass: "أحسنت أيها المحقق! 🎉" } };
  const uj = (k, v) => { let s = UIJ[window.I18N.lang]?.[k] || UIJ.en[k]; if (v) for (const x in v) s = s.split("{" + x + "}").join(v[x]); return s; };

  // mode "judge": decide for each statement which group it belongs to, then check
  function openJudge(lv, index, onWin, onClose) {
    const pick = [], el = document.createElement("div");
    let checked = false;
    el.className = "ai-lab"; document.body.appendChild(el);
    const close = () => { el.remove(); onClose(); };
    function render() {
      el.innerHTML = `<div class="ai-box card">
        <div class="row"><span class="i-badge">AI ${index + 1}</span><h2 style="margin:0">${esc(L(lv.title))}</h2><span class="spacer"></span><button class="btn ghost small" data-a="close">${u("close")}</button></div>
        <p>${esc(L(lv.story))}</p>
        <div class="ai-judge">${lv.items.map((x, i) => `<div class="ai-jrow ${checked ? (pick[i] === x.k ? "ok" : "bad") : ""}"><span class="ai-je">${x.e}</span><span class="ai-jt" dir="auto">${esc(L(x.t))}</span>
          <span class="ai-jb">${lv.classes.map((c) => `<button class="btn small ${pick[i] === c.k ? "" : "ghost"}" data-i="${i}" data-c="${c.k}">${c.e} ${esc(L(c.n))}</button>`).join("")}</span></div>`).join("")}</div>
        <div class="row" style="margin-top:14px"><button class="btn teal" data-a="check">${esc(uj("check"))}</button></div>
        <div class="bubble" id="aiMsg" style="margin-top:12px"></div></div>`;
      el.querySelector('[data-a="close"]').onclick = close;
      el.querySelectorAll("[data-i]").forEach((b) => b.onclick = () => { pick[Number(b.dataset.i)] = b.dataset.c; checked = false; render(); });
      el.querySelector('[data-a="check"]').onclick = check;
    }
    const msg = (html, mood) => { const m = el.querySelector("#aiMsg"); m.className = "bubble " + (mood || ""); m.innerHTML = html; };
    async function check() {
      if (lv.items.some((_, i) => !pick[i])) return msg(esc(window.I18N.lang === "ar" ? "اختر جواباً لكل سطر أولاً." : "Choose an answer for every line first."), "bad");
      checked = true; render();
      const right = lv.items.filter((x, i) => pick[i] === x.k).length, score = esc(uj("jscore", { a: right, b: lv.items.length }));
      if (right / lv.items.length >= lv.need) {
        await onWin(3);
        msg(`${score}<br><b>${esc(uj("jpass"))}</b><div class="goal">💡 ${esc(u("lesson"))}: ${esc(L(LESSON[lv.id]))}</div><div style="margin-top:8px"><button class="btn" data-a="finish">${esc(u("finish"))}</button></div>`, "good");
        el.querySelector('[data-a="finish"]').onclick = close;
      } else msg(`${score} ${esc(u("again"))}<div class="goal">💡 ${esc(L(lv.tip))}</div>`, "bad");
    }
    render();
    el.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  }

  function open(lv, index, onWin, onClose) {
    if (lv.mode === "judge") return openJudge(lv, index, onWin, onClose);
    const state = { train: (lv.preset || []).map((x) => ({ ...x, label: x.k })), pool: lv.pool.map((x, i) => ({ ...x, i })), tested: null, passed: false };
    const el = document.createElement("div");
    el.className = "ai-lab";
    document.body.appendChild(el);
    const close = () => { el.remove(); onClose(); };
    function render() {
      const ex = (c) => state.train.map((x, i) => ({ x, i })).filter((o) => o.x.label === c.k);
      el.innerHTML = `<div class="ai-box card">
        <div class="row"><span class="i-badge">AI ${index + 1}</span><h2 style="margin:0">${esc(L(lv.title))}</h2><span class="spacer"></span><button class="btn ghost small" data-a="close">${u("close")}</button></div>
        <p>${esc(L(lv.story))}</p>
        <h3>${esc(u("teach"))}${lv.mode === "fix" ? ` · <span class="muted">${esc(u("tapFix"))}</span>` : ""}</h3>
        <div class="ai-baskets">${lv.classes.map((c) => `<div class="ai-basket"><div class="ai-bh">${c.e} ${esc(L(c.n))}</div><div class="ai-items">${ex(c).map((o) => card(o.x, `data-t="${o.i}" role="button" tabindex="0"`)).join("") || `<span class="muted">${esc(u("empty"))}</span>`}</div></div>`).join("")}</div>
        ${state.pool.length ? `<h3>${esc(u("pool"))}</h3><div class="ai-pool">${state.pool.map((x, j) => `<div class="ai-pick">${card(x)}<div>${lv.classes.map((c) => `<button class="btn ghost small" data-p="${j}" data-c="${c.k}" aria-label="${esc(L(c.n))}">${c.e}</button>`).join("")}</div></div>`).join("")}</div>` : ""}
        <div class="row" style="margin-top:14px"><button class="btn teal" data-a="test">${esc(u("test"))}</button><button class="btn ghost small" data-a="reset">${esc(u("reset"))}</button></div>
        <h3 style="margin-top:14px">${esc(u("tests"))}</h3>
        <div class="ai-tests">${lv.test.map((x, i) => { const r = state.tested?.[i]; const cls = r ? lv.classes.find((c) => c.k === r) : null;
          return `<div class="ai-test ${r ? (r === x.k ? "ok" : "bad") : ""}">${card(x)}<div class="ai-guess">${r ? `${cls?.e || "?"} ${r === x.k ? "✓" : "✗"}` : "?"}</div></div>`; }).join("")}</div>
        <div class="bubble" id="aiMsg" style="margin-top:12px"></div>
      </div>`;
      el.querySelector('[data-a="close"]').onclick = close;
      el.querySelector('[data-a="reset"]').onclick = () => { state.train = (lv.preset || []).map((x) => ({ ...x, label: x.k })); state.pool = lv.pool.map((x, i) => ({ ...x, i })); state.tested = null; render(); };
      el.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => {
        const x = state.pool.splice(Number(b.dataset.p), 1)[0];
        state.train.push({ ...x, label: b.dataset.c }); state.tested = null; render();
      });
      el.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => {
        const x = state.train[Number(b.dataset.t)];
        if (lv.mode === "fix") { const other = lv.classes.find((c) => c.k !== x.label); x.label = other.k; }
        else { state.train.splice(Number(b.dataset.t), 1); if (lv.pool.some((p) => p.e === x.e && p.f === x.f)) state.pool.push(x); }
        state.tested = null; render();
      });
      el.querySelector('[data-a="test"]').onclick = runTest;
    }
    function msg(html, mood) { const m = el.querySelector("#aiMsg"); m.className = "bubble " + (mood || ""); m.innerHTML = html; }
    async function runTest() {
      if (!lv.classes.every((c) => state.train.some((x) => x.label === c.k))) return msg(esc(u("noData")), "bad");
      state.tested = []; render(); msg(esc(u("thinking")));
      for (let i = 0; i < lv.test.length; i++) { await new Promise((r) => setTimeout(r, 280)); state.tested[i] = predict(state.train, lv.test[i].f); render(); msg(esc(u("thinking"))); }
      const right = lv.test.filter((x, i) => state.tested[i] === x.k).length, acc = right / lv.test.length;
      const score = esc(u("score", { a: right, b: lv.test.length, p: Math.round(acc * 100) }));
      if (acc >= lv.need) {
        const stars = acc === 1 ? 3 : 2;
        await onWin(stars);
        msg(`${score}<br><b>${esc(u("pass"))}</b><div class="goal">💡 ${esc(u("lesson"))}: ${esc(L(LESSON[lv.id]))}</div><div style="margin-top:8px"><button class="btn" data-a="finish">${esc(u("finish"))}</button></div>`, "good");
        el.querySelector('[data-a="finish"]').onclick = close;
      } else msg(`${score} ${esc(u("again"))}<div class="goal">💡 ${esc(L(lv.tip))}</div>`, "bad");
    }
    render();
    el.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); if ((e.key === "Enter" || e.key === " ") && e.target.dataset?.t !== undefined) e.target.click(); });
  }

  window.BQ = window.BQ || {};
  window.BQ.AI = { open, title: (lv) => L(lv.title), lesson: (id) => L(LESSON[id]) };
})();
