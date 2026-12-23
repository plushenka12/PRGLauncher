// Launcher window script: library, sessions, sync, imports, settings and the
// mini-tab state. Moved out of index.html so the page can run without
// 'unsafe-inline' scripts; it still runs as a classic script in page order.
const FB_DOC_ID = 'gamevault-data';

document.documentElement.dataset.theme=localStorage.getItem('gv-theme')||'neon';

let games = [];
let activeGameId = null;
let activeStart = null;
let activeSource = 'manual';
// Time the PC was asleep during the running session.
let activePaused = 0, activeBeat = 0;
const timerBase = () => activeStart + activePaused;
let timerInterval = null;
let steamSetupGameId = null;
let steamSetupInterval = null;
let steamSetupSawDownload = false;
let steamSetupSteamHidden = false;
let downloadsInterval = null;
const steamPromptedAppIds = new Set();
const steamStatusCache = new Map();
// The library filters are remembered on this PC, like the sort order.
const LIBRARY_FILTERS_KEY='gv-library-filters-v1';
const savedFilters=(()=>{try{const value=JSON.parse(localStorage.getItem(LIBRARY_FILTERS_KEY)||'{}');return value&&typeof value==='object'?value:{};}catch{return {};}})();
const savedFilter=(name,allowed)=>allowed(savedFilters[name])?savedFilters[name]:'all';
let filter = savedFilter('status',value=>['Playing','Backlog','Completed','QuickPlay'].includes(value));
let yearFilter = savedFilter('year',Number.isInteger);
let ratingFilter = savedFilter('rating',value=>/^(rated|unrated|[1-9]|10)$/.test(value));
let lengthFilter = savedFilter('length',value=>['short','medium','long','epic','unknown'].includes(value));
let platformFilter = savedFilter('platform',value=>typeof value==='string'&&value.length<60);
function saveLibraryFilters(){try{localStorage.setItem(LIBRARY_FILTERS_KEY,JSON.stringify({status:filter,year:yearFilter,rating:ratingFilter,length:lengthFilter,platform:platformFilter}));}catch{}}
let libraryQuery = '';
let librarySort = localStorage.getItem('gv-library-sort-v1') || 'recent';
let showQuickPlay = localStorage.getItem('gv-show-quickplay-v1') === '1';
let skipMergeOnce=false;
let editingId = null;
let detailId = null;
let editReturnToDetailId = null;
let timeEditId = null;
let selectedPlatform = 'PC';
let selectedRating = 0;
let searchTimeout = null;
const PRG_OWNER_UID='Qf6BCLccnvfJv5JEjROoxYlwhSv1';
let fbApp=null,fbDb=null,fbAuth=null,fbUnsub=null,syncActive=false,syncDebounceTimer=null,currentUser=null,deniedAccountLogin=false;
let documentGeneration=null,documentOrderIds=[],documentExpectedCount=0,sessionExpectedCount=0;
// The Browser page (ui-browser.js); created once the page helpers exist.
let browserUi=null;
const profileStorage=createProfileStorage(localStorage,()=>currentUser);
const syncTools=createFirebaseSyncTools();
const documentTools=createDocumentSyncTools();
const sessionTools=createSessionSyncTools();
const uiTools=createRendererUiTools();
const libraryGrid=createLibraryGrid({
  signature:gameCardSignature,
  prepareCard:card=>translateDom(card),
  createCard:game=>uiTools.createGameCard(game,{
    activeGameId,activeStart:timerBase(),coverEl,createStatusButton,fmtTime,fmtHours,
    sessionCountText,translate:t,isGuest:()=>Boolean(guestBlock()),stopTimer,launchAndTrack,openDetail,openMenu:openGameMenu
  })
});
const detailUi=createGameDetailUi();
const detailFocus=detailUi.createFocusController();
const settingsUi=createSettingsUi({storage:localStorage});
const importModalUi=createImportModalUi({translate:t});
const historyUi=createGameHistoryUi();
const a11yUi=createA11yUi();
const feedbackUi=createFeedbackUi();
const yearStats=createYearStats();
const schema=createSchemaMigrations();
const canonical=createCanonicalModel();
const syncState=createSyncState();
const perfMetrics=createPerfMetrics(performance);
const steamUtils=createSteamUtils();
const nintendoUtils=createNintendoUtils();
const rawgUtils=createRawgUtils();
const hltbUtils=createHltbUtils();
const progressUtils=createProgressUtils();
const n3dsUtils=createN3dsUtils();
let syncRetryTimer=null,syncRetryDelay=5000,syncConflictRemote=null,syncConflictResolving=false,libraryEditRevision=0,syncGeneration=0;
const syncRetryQueue=syncTools.createFirebaseSyncQueue({
  isCurrentUser:user=>Boolean(user?.uid&&currentUser?.uid===user.uid),
  isBusy:()=>syncState.isRetrying(),
  isOffline:()=>navigator.onLine===false,
  onStatus:(state,reason,wait)=>{console.warn(`[Sync] ${reason}; retrying in ${Math.round(wait/1000)}s`);setSyncBadge(state);},
  onRetry:user=>startUserSync(user)
});
const FB_HARDCODED = {
  apiKey: 'AIzaSyBL-IHjUiSlmJ2N_caWx_MWAI8v2RL4Rpw',
  authDomain: 'gametracker-30c93.firebaseapp.com',
  projectId: 'gametracker-30c93',
  storageBucket: 'gametracker-30c93.appspot.com',
  appId: '1:982157495201:web:950a69a05274c04f1899e0'
};
let fbConfig = FB_HARDCODED;

const UI_COPY=[
  ['Твій ігровий простір','Your game space'],['Увійди','Sign in'],['Створити акаунт','Create account'],['Продовжити з Google','Continue with Google'],['Забув пароль?','Forgot password?'],['PRG Account не підключено','PRG Account is not connected'],['Цей PRG Account не має доступу до лаунчера.','This PRG Account does not have access to the launcher.'],
  ['Плаваючий мінібар','Floating mini-bar'],['Згорнути','Minimize'],['Розгорнути','Maximize'],['Сховати в трей','Hide to tray'],['Налаштування','Settings'],['Відкрити налаштування','Open settings'],['Закрити налаштування','Close settings'],['Сховати велике вікно; міні-таб лишається на екрані','Hide the big window; the mini-tab stays on screen'],['Сховати в міні-таб','Hide to mini-tab'],['Згорнути застосунок','Minimize app'],['Розгорнути або відновити розмір вікна','Maximize or restore window'],['Сховати PRGLauncher у системний трей','Hide PRGLauncher in the system tray'],['Закрити налаштування','Close settings'],['Офлайн','Offline'],['Пауза','Pause'],
  ['Бібліотека','Library'],['Завантаження','Downloads'],['Статистика','Statistics'],['Усі','All'],['Граю','Playing'],['Беклог','Backlog'],['Пройдено','Completed'],['Швидкі','Quick Play'],['Показувати швидкі ігри','Show Quick Play games'],['+ Додати гру','+ Add Game'],['Фільтри','Filters'],['Сховати фільтри','Hide filters'],
  ['Усі роки','All years'],['Усі оцінки','All ratings'],['Тільки з оцінкою','Rated only'],['Без оцінки','Unrated'],['Усі платформи','All platforms'],['Пошук у бібліотеці…','Search library…'],['Остання сесія','Last session'],['Найбільше часу','Most playtime'],['Назва A–Я','Title A–Z'],['Нещодавно додані','Recently added'],
  ['Загальні','General'],['Вигляд','Appearance'],['Інтеграції','Integrations'],['Дані','Data'],['Зберігання та безпека','Storage and safety'],['Мова','Language'],['Мова інтерфейсу','Interface language'],['Застосовується одразу та зберігається для наступних запусків.','Applies immediately and is saved for future launches.'],
  ['Тема оформлення','Theme'],['Неоновий фіолетовий','Neon Violet'],['Океан','Ocean'],['Жар','Ember'],['Рожева','Rose'],['Графіт','Slate'],['Масштаб інтерфейсу','Interface scale'],['90% · компактний','90% · compact'],['100% · стандартний','100% · standard'],['110% · більший','110% · large'],['120% · великий','120% · extra large'],['Збільшує текст і всі елементи інтерфейсу.','Scales text and all interface elements.'],
  ['Посилання на Steam-профіль','Steam profile link'],['Завантажити бібліотеку Steam','Load Steam library'],['Імпорт встановлених ігор','Import installed games'],['Імпорт BACKLOG','Import BACKLOG'],['Steam-профіль підключено','Steam profile connected'],['Steam-профіль не підключено','No Steam profile connected'],['Профіль використовується для імпорту бібліотеки.','This profile is used for library imports.'],['Встав посилання нижче, щоб підключити профіль для імпорту.','Paste a link below to connect a profile for importing.'],['Від’єднати Steam','Disconnect Steam'],['Від’єднати Steam-профіль','Disconnect Steam profile'],['Немає підключеного Steam-профілю','No Steam profile connected'],['Від’єднати Steam-профіль? Ігри вже додані до лаунчера залишаться.','Disconnect Steam profile? Games already added to the launcher will remain.'],['Підключення Nintendo Account','Connect Nintendo Account'],['Не підключено','Not connected'],['Підключити Nintendo Account','Connect Nintendo Account'],['Запросити весь список','Request full list'],['Синхронізувати зараз','Sync now'],['Від’єднати Nintendo Account','Disconnect Nintendo Account'],['Підтягнути обкладинки для Nintendo-ігор','Fetch Nintendo game covers'],
  ['Резервна копія','Backup'],['Оновлення','Updates'],['Обслуговування бібліотеки','Library maintenance'],['Оновити теги','Refresh tags'],['Копіювати сайт','Copy website'],['Вийти','Sign out'],['Перевірити оновлення','Check for updates'],['Завантажити','Download'],['Встановити','Install'],
  ['Підготовка гри','Preparing game'],['Гра ще не готова','Game is not ready yet'],['До бібліотеки','Back to library'],['Нові ігри у BACKLOG','New BACKLOG games'],['Обери ігри та статус для імпорту в PRGLauncher.','Choose games and a status to import into PRGLauncher.'],['Пошук ігор у списку','Search games in the list'],['Обрати всі','Select all'],['Зняти вибір','Clear selection'],['Не зараз','Not now'],['Додати вибрані','Add selected'],
  ['Оновити теги (EN)','Refresh tags (EN)'],['Скасувати','Cancel'],['Почати','Start'],['Додати гру','Add Game'],['Редагувати гру','Edit Game'],['Пошук у RAWG','Search on RAWG'],['Назва *','Title *'],['Статус','Status'],['Пріоритет беклогу','Backlog priority'],['Рік додавання','Year added'],['Платформа','Platform'],['Обкладинка URL','Cover URL'],['Нотатки','Notes'],['Зберегти','Save'],['Зберегти нотатки','Save notes'],['Закрити','Close'],['Видалити','Delete'],['Видалити сесію','Delete session'],['Редагувати час','Edit time'],['Журнал сесій','Session log'],['Оцінка','Rating'],['Скинути','Clear'],['Змінити час','Edit time'],['Загальний час гри','Total playtime'],['Сесії','Sessions'],['Швидкі','Quick Play'],['Показувати швидкі ігри','Show Quick Play games'],['Додати сесію вручну','Add session manually'],['Дата','Date'],['Год','Hour'],['Хв','Min'],['Зберегти зміни','Save changes'],
  ['Усього ігор','Total Games'],['Загальний час','Total Playtime'],['Найпопулярніші ігри за часом','Top Games by Playtime'],['Розподіл за статусом','Status Breakdown'],['Платформи','Platform Distribution'],['Найкращі жанри','Top Genres'],['Активність (останні 26 тижнів)','Activity (last 26 weeks)'],['Статистика сесій','Session Stats'],['Найкраще оцінені ігри','Top Rated Games'],['Розподіл оцінок','Rating Distribution'],['Більше статистики','More statistics'],
  ['Інформація','Info'],['Грати в Steam','Play in Steam'],['Почати таймер','Start timer'],['Зараз граю','Now playing'],['Очікування','Stand By'],['Змінити статус','Change status'],['Змінити статус гри: ','Change game status: '],['QuickPlay','Quick Play'],['Ще немає даних','No data yet'],['Немає сесій','No sessions'],['Ще немає сесій','No sessions yet'],['Редагувати','Edit'],['сесія','session'],['сесій','sessions'],['ігри','games'],['гра','game'],
  ['Час проходження HLTB','HLTB completion times'],['Пошук даних HLTB…','Looking up HLTB…'],['HLTB ще не знайдено для цієї гри.','HLTB has not been found for this game yet.'],['HLTB тимчасово недоступний. Спробуй ще раз трохи пізніше.','HLTB is temporarily unavailable. Try again a little later.'],['Основний сюжет','Main Story'],['Сюжет + додаткове','Main + Extras'],['На 100%','Completionist'],['Усі стилі','All Styles'],['Немає даних','No data'],['Відкрити HLTB','Open HLTB'],['Оновити HLTB','Refresh HLTB'],['Змінити збіг','Change match'],['Сховати HLTB','Hide HLTB'],['Показати HLTB','Show HLTB'],['Дані HLTB приховано для цієї гри.','HLTB data is hidden for this game.'],['Обери версію гри в HLTB','Choose the game version in HLTB'],['Є кілька можливих збігів. Обери правильну версію — це збережеться у твоїй бібліотеці.','There are several possible matches. Choose the correct version — it will be saved in your library.'],['Шукати іншу назву','Search a different title'],['Пошук у HLTB','Search HLTB'],['Нічого не знайдено. Спробуй іншу назву гри.','Nothing was found. Try a different game title.'],['Натисни «Оновити HLTB», щоб спробувати ще раз.','Press “Refresh HLTB” to try again.'],['Дані з HowLongToBeat.com','Data from HowLongToBeat.com'],['Твій час','Your time'],['До Main Story','To Main Story'],['Очистити зв’язок','Clear match'],['Зв’язок HLTB очищено','HLTB match cleared'],
  ['Огляд','Overview'],['Історія','History'],['Історія гри','Game history'],['Гру додано до бібліотеки','Game added to library'],['Імпортовано з','Imported from'],['Змінено статус','Status changed'],['Редагування гри','Game edited'],['Прив’язано HLTB','HLTB match linked'],['Сесія гри','Play session'],['Немає подій','No history events yet'],
  ['Відгук','Review'],['Напиши власний відгук. Markdown допоможе оформити заголовки, списки, посилання та акценти.','Write your own review. Markdown lets you add headings, lists, links and emphasis.'],['Жирний','Bold'],['Курсив','Italic'],['Заголовок','Heading'],['Список','List'],['Цитата','Quote'],['Посилання','Link'],['Текст відгуку · Markdown','Review text · Markdown'],['Що сподобалося, що ні, кому б порадив цю гру…','What worked, what did not, and who would you recommend it to…'],['Попередній перегляд','Preview'],['Тут з’явиться готовий відгук.','Your formatted review will appear here.'],['Показувати відгук на гостьовому сайті','Show review on guest website'],['Спочатку відгук приватний. Публікація працює тільки разом із публічним PRG Recap; особисті нотатки не публікуються.','Reviews are private by default. Publishing requires public PRG Recap; personal notes are never published.'],['Зберегти відгук','Save review'],['Є незбережені зміни','Unsaved changes'],['Відгук збережено','Review saved'],['Відгук і гру буде видно гостям.','Guests will see this review and its game.'],
  ['Публічна бібліотека','Public library'],['Окремий дозвіл для гостьового сайту: назви, обкладинки, статуси, платформи, оцінки, загальний час і кількість сесій. Приватні нотатки та шляхи запуску не передаються. Потрібен увімкнений публічний Recap.','Separate permission for the guest site: titles, covers, statuses, platforms, ratings, total playtime and session counts. Private notes and launch paths are not shared. Public Recap must be enabled.'],
  ['Для публікації скороти відгук до 3000 символів.','Shorten the review to 3000 characters before publishing.'],
  ['Показати ігри зі статусом Playing','Show games with Playing status'],['Показати ігри зі статусом Backlog','Show games with Backlog status'],['Показати завершені ігри','Show completed games'],['Нова гра у Steam','New Steam game'],['PRGLauncher помітив, що ти запустив гру, якої ще немає у бібліотеці.','PRGLauncher detected a Steam game that is not in your library yet.'],['Статус гри','Game status'],['Додати в бібліотеку','Add to library'],['Попередній час: перевіряємо Steam…','Previous playtime: checking Steam…'],['Попередній час: дані Steam недоступні','Previous playtime: Steam data unavailable'],
  ['PRG ОБЛІКОВИЙ ЗАПИС','PRG ACCOUNT'],['Синхронізовано','Synced'],['Помилка синхронізації','Sync error'],['Немає результатів','No results'],['Пошук…','Searching…'],['Завантаження даних Steam…','Loading Steam data…'],['Читаємо Steam…','Reading Steam…'],['Показано','Showing'],['з','of'],['Вже є у лаунчері','Already in launcher'],['Ігор не знайдено. Перевір Steam на цьому ПК або обери інше джерело імпорту.','No games found. Check Steam on this PC or choose another import source.'],
  ['Гра готова до запуску','Game is ready to launch'],['Steam знайшов установлену гру','Steam found the installed game'],['Запустити гру і таймер','Launch game and timer'],['Steam готує завантаження…','Steam is preparing the download…'],['Завантаження скасовано в Steam','Download cancelled in Steam'],['Steam прибрав гру з черги','Steam removed the game from the queue'],['Спробувати завантажити ще раз','Try downloading again'],['Steam не знайдено','Steam was not found'],['Встановіть Steam або запустіть його хоча б один раз','Install Steam or start it at least once'],['Очікуємо, поки Steam почне встановлення…','Waiting for Steam to start installing…'],['Запит на встановлення надіслано Steam','Install request sent to Steam'],['Перевіряємо Steam…','Checking Steam…'],
  ['У цьому фільтрі поки порожньо','This filter is empty'],['Спробуй змінити фільтри або додай нову гру до бібліотеки.','Try changing filters or adding a game to your library.'],['Ще немає сесій','No sessions yet'],['Створи PRG-акаунт — твоя бібліотека та сайт будуть тільки твоїми.','Create a PRG Account — your library and website will be yours alone.'],['У мене вже є акаунт','I already have an account'],['Увійди, щоб синхронізувати бібліотеку та отримати власну сторінку статистики.','Sign in to sync your library and get your own statistics page.'],['Посилання скопійовано','Link copied']
];
UI_COPY.push(...[
  ['Імпорт Backloggd','Import Backloggd'],['Імпорт публічного профілю','Import public profile'],['Посилання на профіль Backloggd','Backloggd profile link'],['Перенесе вибрані ігри зі сторінки Backloggd. Пароль і приватні дані не потрібні.','Imports selected games from a Backloggd page. No password or private data is needed.'],['Працює лише з публічним профілем. Wishlist та нестандартні стани не імпортуються автоматично.','Works with public profiles only. Wishlist and custom states are not imported automatically.'],['Встав URL профілю, щоб почати.','Paste a profile URL to begin.'],['Переглянь публічний профіль, вибери ігри та задай їм статус у PRGLauncher.','Review the public profile, choose games and set their PRGLauncher status.'],['Ще не завантажено.','Not loaded yet.'],['Імпортувати оцінки','Import ratings'],['Імпортувати платформи','Import platforms'],['Ігор не знайдено','No games found'],['У профілі Backloggd не знайдено публічних ігор. Перевір URL і видимість бібліотеки.','No public games found in this Backloggd profile. Check the URL and library visibility.'],['Backloggd не дозволив завантаження профілю. Перевір, що профіль публічний, або відкрий його в браузері й спробуй ще раз.','Backloggd blocked the profile request. Check that the profile is public, or open it in a browser and try again.']
]);
UI_COPY.push(['Оновити RAWG-обкладинки','Refresh RAWG covers'],['Оновлюємо…','Refreshing…'],['Немає Backloggd-ігор','No Backloggd games']);
UI_COPY.push(['Не вдалося отримати стан Steam','Could not read Steam status'],['Перевір, чи запущений Steam, і спробуй ще раз.','Check that Steam is running and try again.'],['Немає активних завантажень','No active downloads']);
UI_COPY.push(['Обери, звідки взяти гру для бібліотеки.','Choose where to add a game from.'],['Закрити вибір джерела','Close source picker'],['Підключені джерела','Connected sources'],['Підключених джерел поки немає.','No sources connected yet.'],['Обрати ігри з бібліотеки профілю','Choose games from the profile library'],['Додати з Nintendo','Add from Nintendo'],['Обрати ігри з play activity','Choose games from play activity'],['Встав посилання на публічний Steam-профіль. Пароль не потрібен.','Paste a public Steam profile link. No password is needed.'],['Посилання на Steam-профіль','Steam profile link'],['Завантажити бібліотеку','Load library'],['Інші способи','Other ways'],['Знайти через RAWG','Find with RAWG'],['Додати гру вручну','Add a game manually'],['Гра з пристрою','Game from this device'],['Вибрати .exe або файл застосунку','Choose an .exe or app file'],['Керувати інтеграціями в налаштуваннях','Manage integrations in Settings'],['Встав повне https-посилання steamcommunity.com/id/… або /profiles/…','Paste a full https://steamcommunity.com/id/… or /profiles/… link']);
UI_COPY.push(['Твоя бібліотека поки порожня','Your library is empty for now'],['Додай першу гру або підключи Steam у налаштуваннях.','Add your first game or connect Steam in Settings.'],['Імпортуй ігри зі Steam або додай гру вручну.','Import games from Steam or add a game manually.'],['Імпортувати зі Steam','Import from Steam'],['Підключити Steam','Connect Steam'],['За цим пошуком ігор немає','No games match this search'],['Скинь пошук і фільтри, щоб знову побачити бібліотеку.','Clear search and filters to see your library again.'],['Скинути фільтри','Clear filters'],['Коли Steam почне завантаження, прогрес з’явиться тут.','When Steam starts a download, its progress will appear here.'],['Додай гру зі Steam, щоб стежити за її встановленням тут.','Add a Steam game to track its installation here.'],['Перевірити знову','Check again'],['До бібліотеки','Go to library'],['За цей рік сесій ще немає','No sessions for this year yet'],['Статистика з’явиться після першої гри','Your stats will appear after your first game'],['Обери інший рік або запусти гру з бібліотеки, щоб записати сесію.','Choose another year or launch a game from your library to record a session.'],['Додай гру та запусти таймер — тут з’являться час, сесії й підсумки року.','Add a game and start its timer to see playtime, sessions, and your yearly summary here.']);
UI_COPY.push(['Метадані ігор','Game metadata'],['Оновити HLTB всюди','Refresh HLTB everywhere'],['Оновити обкладинки всюди','Refresh covers everywhere'],['Масове оновлення ще не запускалось.','Bulk refresh has not been started yet.'],['Конфлікти та ігри без збігу','Conflicts and unmatched games'],['Оновлено','Updated'],['Не знайдено','Not found'],['Помилка','Error']);
UI_COPY.push(['Встав URL гри HLTB або введи іншу назву, потім натисни «Пошук у HLTB».','Paste an HLTB game URL or enter another title, then press “Search HLTB”.']);
UI_COPY.push(['Імпортований час без підтвердженої дати','Imported time without a confirmed date']);
UI_COPY.push(['Усі ігри року','All games of the year']);
UI_COPY.push(['Завантажити картинку','Download image'],['Поділитися картинкою','Share image']);
UI_COPY.push(['Джерела','Sources']);
UI_COPY.push(['Найактивніший місяць','Most active month']);
UI_COPY.push(['Підключай джерела й керуй імпортом ігор в одному місці.','Connect sources and manage game imports in one place.'],['Інші дії Steam','More Steam actions'],['Налаштування Nintendo','Nintendo options'],['Локальні встановлені ігри','Locally installed games'],['Додатково','More options'],['Nintendo Account авторизовано','Nintendo Account connected'],['Nintendo Account від’єднано','Nintendo Account disconnected'],['Остання синхронізація: ще не виконувалась','Last sync: not yet run']);
UI_COPY.push(['Потрібні публічні профіль і «Деталі ігор». Завантажимо також невстановлені ігри; ти вибереш, що додати.','Your profile and Game Details must be public. Uninstalled games are included; you choose what to add.'],['Локальний імпорт встановлених ігор або колекції BACKLOG; не замінює повну онлайн-бібліотеку.','Local import of installed games or the BACKLOG collection; not the full online library.'],['Синхронізує play activity Switch і Switch 2. Вхід відкривається у вікні Nintendo; PRGLauncher не бачить твій пароль.','Syncs Switch and Switch 2 play activity. Sign-in opens in a Nintendo window; PRGLauncher cannot see your password.'],['Ігри додаються лише після твого підтвердження.','Games are added only after you confirm.'],['Автосинхронізація','Auto-sync'],['Інтервал','Interval'],['15 хв','15 min'],['30 хв','30 min'],['60 хв','60 min'],['Якщо кнопка Nintendo не повертає в лаунчер','If Nintendo does not return to the launcher'],['Скопіюй адресу кнопки вибору користувача у вікні Nintendo та встав URL нижче.','Copy the user-selection button link from Nintendo and paste its URL below.'],['Завершити авторизацію з URL','Finish sign-in with URL']);
UI_COPY.push(['Діагностика','Diagnostics'],['Export diagnostics','Export diagnostics'],['Експортує технічний стан без нотаток, Steam ID, токенів і повної бібліотеки.','Exports technical state without notes, Steam IDs, tokens or the full library.'],['Backup має неправильну структуру.','Backup has an invalid structure.'],['Backup містить пошкоджену або дубльовану гру.','Backup contains a damaged or duplicate game.'],['Backup містить пошкоджений журнал сесій.','Backup contains a damaged session log.'],['Конфлікт синхронізації','Sync conflict'],['Локальна та хмарна бібліотеки різняться. Обери, яку версію залишити.','Local and cloud libraries differ. Choose which version to keep.'],['Взяти хмарні дані','Keep cloud data'],['Залишити мої дані','Keep my data'],['Backup збережено','Backup saved'],['Backup імпортовано','Backup imported'],['Діагностику збережено','Diagnostics saved']);
UI_COPY.push(['Публічний PRG Recap','Public PRG Recap'],['Дозволяє сайту показувати агреговану статистику за твоїм персональним посиланням.','Allows the website to show aggregated statistics through your personal link.'],['Показувати','Show'],['Видалення даних','Data deletion'],['Локальне очищення залишає хмару. Видалення хмарної бібліотеки прибирає також локальну копію та публічний Recap.','Clearing local data keeps the cloud copy. Deleting the cloud library also removes the local copy and public Recap.'],['Очистити локальні','Clear local'],['Видалити хмарні','Delete cloud'],['Хмарні дані видалено','Cloud data deleted']);
UI_COPY.push(['Скасовано','Undone']);
UI_COPY.push(['Сесію видалено','Session deleted'],['Сесію відредаговано','Session edited'],['Час гри змінено','Playtime edited']);
UI_COPY.push(['Об’єднано з','Merged with'],['іншою карткою','another game card']);
UI_COPY.push(['Дублікатів не знайдено','No duplicates found'],['Об’єднати','Merge'],['Основна: ','Primary: ']);
UI_COPY.push(['Схоже, ця гра вже є в бібліотеці. Об’єднати картки чи залишити окремо?','This game appears to be in your library already. Merge the cards or keep them separate?'],['Залишити окремо','Keep separate'],['Знайдено груп дублікатів','Duplicate groups found'],['Перша картка в групі буде основною.','The first card in each group will be kept.']);
UI_COPY.push(['Поділитися recap','Share recap'],['Скопійовано','Copied']);
UI_COPY.push(['Звіт','Report'],['Відкрити персональний звіт на PRGTracker','Open your personal PRGTracker report'],['Увійди, щоб відкрити звіт','Sign in to open your report'],['Увійди в PRG Account, щоб відкрити звіт.','Sign in to PRG Account to open your report.'],['Твій рік у іграх','Your year in games'],['Твоя особиста історія гри за рік','Your personal gaming story for the year'],['Рік recap','Recap year'],['Активність','Activity'],['Додано','Added'],['Награно','Played'],['Сесій','Sessions'],['Активних днів','Active days'],['Найдовша серія','Longest streak'],['Ігор зіграно','Games played'],['дн.','days'],['Гра року','Game of the year'],['Топ ігор за часом','Top games by time'],['Активність по місяцях','Activity by month'],['Час за платформами','Time by platform']);
UI_COPY.push(
  ['Найбільше часу пішло на','Most time went to'],['Найдовша сесія','Longest session'],
  ['Середня сесія','Average session'],['Останні сесії','Recent sessions'],
  ['Ігри цього року','Games played this year'],['Найчастіше повертався','Most revisited'],
  ['без перерви','without a break'],['Експортувати JSON','Export JSON'],
  ['Імпортувати JSON','Import JSON'],['Експортувати діагностику','Export diagnostics'],
  ['Оновити теги','Refresh tags'],['Оновлення тегів','Refreshing tags'],
  ['Оберіть ігри для імпорту','Choose games to import'],
  ['Не пропонувати необрані ігри знову','Do not suggest unselected games again'],
  ['Знайдено','Found'],['ігор — обери та задай статус','games — select and set status'],
  ['Статус для','Status for'],['год','h'],['час не вказано','time unavailable'],
  ['Імпортовано','Imported'],['нових ігор','new games'],
  ['Імпортувати вибране','Import selected'],['Готово','Done'],['Обрати гру','Select game']
);
UI_COPY.push(['Повторно увійти в Nintendo','Sign in to Nintendo again'],['Nintendo-сесія недійсна. Увійди повторно; ігри й час залишаться.','Nintendo session is no longer valid. Sign in again; your games and playtime will stay.']);
// Static labels in the game card, time editor and add-game form.
UI_COPY.push(['Час у грі','Playtime'],['Середня сесія','Avg Session'],['Остання гра','Last Played'],['Журнал сесій','Session Log'],['Змінити час','Edit Time'],['Зберегти нотатки','Save Notes'],['Деталі гри','Game details'],['Год','Hours'],['Сек','Sec'],['+ Додати','+ Add'],['Зберегти зміни','Save Changes'],['Інше','Other'],['наприклад, Elden Ring…','e.g. Elden Ring...'],['Назва гри','Game title'],['Заповнюється з RAWG або встав URL','Auto-filled from RAWG or paste URL'],['Особисті думки…','Personal thoughts...'],['Особисті нотатки...','Personal notes...'],['Звук','Sound'],['Монітор','Monitor'],['Якість','Quality'],['Без звуку','No sound'],['основний','main'],['Додатковий софт','Companion apps'],['+ Додати програму','+ Add program'],['Запускаються разом із грою одним кліком: з картки, з бібліотеки чи з міні-таба.','They start together with the game in one click: from the card, the library or the mini-tab.'],['Закривати з грою','Close with game'],['Прибрати програму','Remove program'],['Не знайдено на цьому ПК','Not found on this PC'],['Лише .exe — вибери програму заново','.exe only — choose the program again'],['Не вдалося запустити: ','Could not start: '],['Лаунчер запускає лише .exe. Відкрий картку гри й вибери .exe заново.','The launcher can only start .exe files. Open the game card and choose the .exe again.']);
UI_COPY.push(['Деталі','Details'],['← → статус · A змінити · B або Y закрити','← → status · A to change · B or Y to close'],['Режим геймпада','Gamepad mode'],['Режим геймпада: бібліотека на весь екран для гри з дивана','Gamepad mode: the library full screen for playing from the couch'],['Нещодавні','Recent'],['Усі ігри','All games'],['Грати','Play'],['Вийти','Exit'],['Розділи','Sections'],['Вибір','Select'],['Зараз граєш','Playing now'],['Тут поки порожньо','Nothing here yet'],['Перемкни розділ кнопками LB / RB.','Switch sections with LB / RB.'],['від HLTB Main Story','of HLTB Main Story'],['Запуску немає — A запустить таймер','No launcher for this game — A starts the timer'],['Нещодавні ігри','Recent games'],['Режим','Mode'],['На весь екран','Full screen'],['У вікні','In a window'],['Довжина за HLTB Main Story','Length by HLTB Main Story'],['Будь-яка довжина','Any length'],['До 5 год','Up to 5 h'],['5–20 год','5–20 h'],['20–50 год','20–50 h'],['Понад 50 год','Over 50 h'],['Без даних HLTB','No HLTB data'],['Сховати підказку','Dismiss suggestion'],['Є підказка щодо статусу','Status suggestion available'],['Темп і беклог','Pace and backlog'],['Твій темп','Your pace'],['Залишилось у беклозі','Left in the backlog'],['Прогноз беклогу','Backlog forecast'],['Найближче до фінішу','Closest to the finish'],['Немає ігор «Граю» з даними HLTB','No Playing games with HLTB data'],['Вимкнено','Off'],['Експорт бібліотеки','Library export'],['Таблиця для Excel чи Google Sheets: назви, платформи, статуси, оцінки, час і сесії. Нотатки, шляхи запуску й акаунти не потрапляють.','A table for Excel or Google Sheets: titles, platforms, statuses, ratings, time and sessions. Notes, launch paths and accounts are left out.']);
UI_COPY.push(['Приймає час гри з 3DS із Luma3DS через домашню мережу. Поклади prg3ds.3dsx у папку /3ds на SD-картці, відкрий його в Homebrew Launcher і введи адресу, порт і код звідси.','Receives play time from a 3DS running Luma3DS over your home network. Put prg3ds.3dsx in the /3ds folder on the SD card, open it in the Homebrew Launcher and enter the address, port and code shown here.'],['Приймати дані з 3DS','Receive data from the 3DS'],['Вимкнено. Увімкни, коли надсилатимеш дані з 3DS.','Off. Turn it on when you send data from the 3DS.'],['Новий код','New code'],['Даних з 3DS ще не було.','No data from the 3DS yet.'],['Під час першого ввімкнення Windows може спитати про доступ до мережі — дозволь його для приватних мереж. Повторне надсилання не дублює сесії.','The first time, Windows may ask about network access — allow it for private networks. Sending again does not duplicate sessions.'],['Адреса ПК','PC address'],['Порт','Port'],['Код спарювання','Pairing code'],['Немає підключення до мережі','No network connection'],['Не вдалося ввімкнути приймання даних.','Could not turn on receiving.']);
UI_COPY.push(['Підготовка','Preparing'],['Завантажується','Downloading'],['Розпакування','Unpacking'],['Перевірка файлів','Verifying files'],['Встановлення','Installing'],['Зупиняється','Stopping'],['У черзі Steam','Queued in Steam'],['На паузі','Paused'],['Зупинено в Steam','Stopped in Steam'],['Очікування Steam','Waiting for Steam'],['Усього','Total'],['Оновлення гри','Game update'],['Немає в бібліотеці','Not in the library'],['Steam ще не повідомив точний розмір','Steam has not reported the exact size yet']);
UI_COPY.push(['Не пропонувати більше','Don’t offer again'],['Програми Steam, які не пропонувати','Steam apps not to offer'],['Лаунчер не пропонує додати ці програми в бібліотеку, коли вони запущені в Steam, і не рахує їхній час.','The launcher does not offer to add these apps to the library when they run in Steam, and does not count their time.'],['Поки порожньо. Програма з’явиться тут, якщо у вікні «Нова гра у Steam» натиснути «Не пропонувати більше».','Empty for now. An app appears here when you press “Don’t offer again” in the “New game in Steam” window.'],['Пропонувати знову','Offer again']);
UI_COPY.push(['Міні-таб','Mini-tab'],['Показувати міні-таб','Show the mini-tab'],['Невелике вікно поверх інших: таймер, встановлені ігри й кнопка Switch. Сховати його можна й кнопкою «—» у ньому самому, а повернути — тут або в меню трею.','A small window above the others: the timer, installed games and the Switch button. You can also hide it with its own “—” button, and bring it back here or from the tray menu.']);
UI_COPY.push(['Монітор → ПК','Monitor → PC'],['Монітор → Switch','Monitor → Switch'],['ПК','PC'],['Налаштувати Switch на моніторі','Set up the Switch on the monitor'],['Монітор ще перемикається…','The monitor is still switching…'],['Switch на моніторі','Switch on the monitor'],['Switch підключено прямо в HDMI монітора, а лаунчер перемикає вхід монітора по DDC/CI. Одна кнопка працює в обидва боки: на Switch і назад на ПК. Вона є в заголовку лаунчера (Switch / ПК), у міні-табі (🎮), у списку переходів («Switch на моніторі»), у режимі геймпада (X) і в меню трею. Звук іде з динаміків або гнізда для навушників монітора. У меню монітора має бути увімкнено DDC/CI.','The Switch is plugged straight into the monitor’s HDMI, and the launcher switches the monitor’s input over DDC/CI. One button works both ways: to the Switch and back to the PC. It is in the launcher’s header (Switch / PC), in the mini-tab (🎮), in the jump list (“Switch on the monitor”), in gamepad mode (X) and in the tray menu. Sound comes from the monitor’s speakers or headphone jack. DDC/CI must be on in the monitor’s menu.']);
UI_COPY.push(['Вхід Switch','Switch input'],['Перемкнути на Switch','Switch to the console'],['Повернути на ПК','Back to the PC'],['Перевірити монітори','Check monitors'],['Перевіряю монітори…','Checking monitors…'],['Жоден монітор не відповідає по DDC/CI. Увімкни DDC/CI у меню монітора й натисни «Перевірити монітори».','No monitor answers over DDC/CI. Turn DDC/CI on in the monitor’s menu and press “Check monitors”.'],['Не вдалося прочитати монітори.','Could not read the monitors.'],['без DDC/CI','no DDC/CI'],['зараз','now'],['Перемикаю монітор…','Switching the monitor…'],['Монітор перемкнено:','Monitor switched:'],['Монітор не прийняв команду. Перевір DDC/CI і вибраний вхід.','The monitor refused the command. Check DDC/CI and the chosen input.'],['Вибраний монітор не знайдено — натисни «Перевірити монітори».','The chosen monitor is not found — press “Check monitors”.'],['Невідомо, на якому вході ПК: спершу перемкни на Switch із лаунчера.','The PC’s input is not known yet: switch to the console from the launcher first.'],['Спершу вибери монітор.','Choose a monitor first.'],['Не вдалося перемкнути монітор.','Could not switch the monitor.']);
UI_COPY.push(['Випадкова гра з беклогу','Random backlog game'],['Відкрити гру','Open game'],['🎲 Ще раз','🎲 Again'],['Беклог порожній','The backlog is empty'],['У беклозі немає ігор за цими фільтрами','No backlog games match these filters'],['Ігор у беклозі:','Games in the backlog:'],['Ігор у беклозі за фільтрами:','Backlog games matching the filters:'],['награно','played']);
UI_COPY.push(['Сховище лаунчера на цьому ПК переповнене. Зміни збережено в хмарі, але не локально — зроби резервну копію в налаштуваннях.','The launcher storage on this PC is full. Changes are saved to the cloud but not locally — make a backup in Settings.']);
UI_COPY.push(['Уся історія','Full history'],['Показати менше','Show less'],['Моя оцінка','My rating'],['Мій відгук','My review'],['Прогрес за HowLongToBeat','HowLongToBeat progress'],['+ Сесія','+ Session'],['Видалити гру','Delete game'],['Відгуку ще немає.','No review yet.']);
UI_COPY.push(['Нещодавно грав','Recently played'],['Зараз','Now'],['Ще не грав','Not played yet'],['Таймер','Timer'],['Меню гри','Game menu'],['Розмір карток','Card size'],['Завершити сесію','End session'],['Запустити таймер','Start timer'],['Випадкова','Random'],['Чому не синхронізувалось?','Why is it not synced?'],['Рахується','Counted'],['Рахуватиметься з наступної синхронізації','Counted from the next sync'],['Ігнорується','Ignored'],['Доповнення або ще не грали','Add-on, or never played'],['Картка є, але не прив’язана','There is a card, but it is not linked'],['Картки немає','No card'],['Не ігнорувати','Stop ignoring'],['Картка для','Card for'],['Вибери картку…','Choose a card…'],['додати час, що вже є','add the time so far'],['Прив’язати','Link'],['Nintendo не повернула жодної гри','Nintendo returned no games'],['Увійти','Sign in'],['Підключимо твою Steam-бібліотеку','Let’s connect your Steam library'],['Це новий PRG Account. Встав посилання на Steam-профіль, щоб завантажити всю бібліотеку і вибрати ігри для PRGLauncher.','This is a new PRG Account. Paste your Steam profile link to load the whole library and choose games for PRGLauncher.'],['Зробити це пізніше','Do it later'],['Увійди, щоб створити персональне посилання','Sign in to create a personal link'],['Тема застосовується одразу та зберігається для наступних запусків.','The theme applies at once and is kept for the next starts.'],['Зберігає каталог, сесії, тему та списки ігнорування.','Saves the library, sessions, theme and ignore lists.'],['Перевірка доступна для встановленої версії.','The check is available in the installed version.'],['Знаходить жанри й теги для ігор, де їх ще немає.','Finds genres and tags for games that have none yet.'],['Оновлює HLTB і RAWG для всієї бібліотеки. Конфлікти та ігри без збігу з’являться нижче.','Refreshes HLTB and RAWG for the whole library. Conflicts and games without a match appear below.'],['Об’єднання дублікатів','Merging duplicates'],['Перевір назви, вибери основну картку та об’єднай джерела й сесії вручну. Останню операцію можна скасувати.','Check the names, choose the main card and merge sources and sessions by hand. The last merge can be undone.'],['Перевірити дублікати','Check duplicates'],['Скасувати останнє об’єднання','Undo the last merge'],['Дублікати бібліотеки','Library duplicates'],['Перевіряємо назви та джерела…','Checking names and sources…'],['Конфлікти метаданих','Metadata conflicts'],['Оберіть правильний збіг для кожної гри.','Choose the right match for each game.'],['Steam працює у фоні. Прогрес береться з його локальних файлів; якщо Steam ще не записав точний обсяг, лаунчер покаже стан без вигаданого відсотка.','Steam runs in the background. Progress comes from its local files; if Steam has not written the exact size yet, the launcher shows the state without an invented percentage.'],['Наявні Steam/Nintendo-сесії залишаться в цій самій картці.','Existing Steam/Nintendo sessions stay on the same card.'],['Буде зроблено запит до RAWG для кожної гри і оновлено жанри та теги англійською. Процес може зайняти хвилину для великої бібліотеки.','RAWG is asked about every game and its genres and tags are refreshed in English. A large library may take a minute.'],['Обробка...','Working...'],['— авто або вручну','— automatic or manual'],['Виконуваний файл','Executable'],['Змінити','Change'],['Робоча папка','Working folder'],['— необов’язково','— optional'],['Параметри запуску','Launch options'],['✕ Скинути','✕ Clear'],['Total Playtime (зміни напряму)','Total Playtime (edit directly)'],['Зміна цього поля замінить загальний playtime (сесії залишаться)','Changing this field replaces the total playtime (sessions stay)'],['Сесії (редагуй або видаляй)','Sessions (edit or delete)'],['Пароль (мінімум 6 символів)','Password (at least 6 characters)'],['Згорнути вікно','Minimize window'],['Розгорнути вікно','Maximize window'],['Пошук у бібліотеці','Search the library'],['Сортування','Sort'],['https://steamcommunity.com/id/твій-профіль','https://steamcommunity.com/id/your-profile'],['Розділи налаштувань','Settings sections'],['Оновити всі теги англійською','Refresh all tags in English'],['Закрити дублікати','Close duplicates'],['Закрити конфлікти','Close conflicts'],['напр. 1245620 (Elden Ring)','e.g. 1245620 (Elden Ring)'],['За замовчуванням — папка гри','The game’s folder by default'],['Напр. --fullscreen','E.g. --fullscreen'],['Не вдалося запустити гру з пристрою.','Could not start the game from this PC.'],['Не вдалося виконати дію через Steam.','Steam could not do that.'],['Додай першу сесію, щоб побачити історію.','Add a first session to see the story.']);
UI_COPY.push(['Рік','Year'],['G   Продовжити з Google','G   Continue with Google']);
UI_COPY.push(['Картинка рекапу','Recap picture'],['активних днів','active days'],['ігор зіграно','games played'],['Не вдалося створити картинку рекапу.','Could not make the recap picture.'],['QR-код','QR code'],['QR-код твоєї бібліотеки','QR code of your library'],['Наведи камеру телефону','Point a phone camera at it']);
UI_COPY.push(...(window.BROWSER_COPY||[]));
const UK_TEXT=new Map(UI_COPY.map(([uk,en])=>[en,uk]));
const EN_TEXT=new Map(UI_COPY.map(([uk,en])=>[uk,en]));
let currentLanguage=localStorage.getItem('gv-language')==='en'?'en':'uk';
const staticTextSources=new WeakMap(),staticAttributeSources=new WeakMap();
function t(value){if(value===null||value===undefined)return value;return (currentLanguage==='uk'?UK_TEXT:EN_TEXT).get(String(value))||String(value);}
function translateDom(root=document.body){
  if(!root)return;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode(node){const tag=node.parentElement?.tagName;return ['SCRIPT','STYLE'].includes(tag)||!node.nodeValue.trim()?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT;}});
  const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
  nodes.forEach(node=>{const source=staticTextSources.get(node)||node.nodeValue;staticTextSources.set(node,source);const prefix=source.match(/^\s*/)?.[0]||'',suffix=source.match(/\s*$/)?.[0]||'',translated=t(source.trim());node.nodeValue=prefix+translated+suffix;});
  root.querySelectorAll?.('[title],[placeholder],[aria-label],[data-tooltip],[data-empty]').forEach(element=>{let attrs=staticAttributeSources.get(element);if(!attrs){attrs={};staticAttributeSources.set(element,attrs);}['title','placeholder','aria-label','data-tooltip','data-empty'].forEach(attribute=>{if(!element.hasAttribute(attribute))return;const source=attrs[attribute]||element.getAttribute(attribute);attrs[attribute]=source;element.setAttribute(attribute,t(source));});});
}
function applyLanguage(language){
  currentLanguage=language==='en'?'en':'uk';localStorage.setItem('gv-language',currentLanguage);document.documentElement.lang=currentLanguage;
  const select=document.getElementById('language-select');if(select)select.value=currentLanguage;
  translateDom();
  if(typeof buildFilterBar==='function'){buildFilterBar();renderGrid();updateStats();if(document.getElementById('page-stats')?.classList.contains('active'))renderStatsPage();}
  translateDom();
  if(activeGameId)updateSessionBar();
  updateSteamProfileUI();
  if(typeof renderMonitorButton==='function')renderMonitorButton();
  setNintendoLastSync(Number(localStorage.getItem(profileStorageKey('gv-nintendo-last-sync-v1'))||0));
  const nintendoStatus=document.getElementById('nintendo-sync-status');
  if(nintendoStatus?.dataset.sourceText)setNintendoSyncStatus(nintendoStatus.dataset.sourceText,nintendoStatus.classList.contains('ready'));
}

const profileStorageKey=key=>profileStorage.key(key);
const loadProfileGames=()=>schema.migrateGames(profileStorage.readJSON('gv-games',[]));
const syncPendingKey=()=>profileStorageKey('gv-sync-pending-v1');
const syncBaseKey=()=>profileStorageKey('gv-sync-base-v1');
const loadSyncBase=()=>{const base=profileStorage.readJSON('gv-sync-base-v1',null);return Array.isArray(base)?base:null;};
const storeSyncBase=sourceGames=>{if(!currentUser)return false;try{localStorage.setItem(syncBaseKey(),JSON.stringify(sourceGames));return true;}catch(error){console.warn('[Sync] Could not retain acknowledged library baseline',error);return false;}};
const hasPendingLibrarySync=()=>Boolean(currentUser&&localStorage.getItem(syncPendingKey())==='1');
const markPendingLibrarySync=()=>{if(currentUser)try{localStorage.setItem(syncPendingKey(),'1');}catch(error){console.warn('[Sync] Could not mark pending changes',error);}};
const clearPendingLibrarySync=()=>{if(currentUser)localStorage.removeItem(syncPendingKey());};
function queueLibrarySync(){
  libraryEditRevision++;
  syncState.markDirty();
  markPendingLibrarySync();
  if(!currentUser||!syncActive)return;
  clearTimeout(syncDebounceTimer);
  syncDebounceTimer=setTimeout(()=>{syncDebounceTimer=null;pushToFb().catch(error=>console.warn('[Sync] Debounced publish failed',error));},350);
}
// A full browser store must not stop the rest of a save: the change stays in
// memory and still goes to the cloud.
let storageFullWarned=false;
function storeLocalLibrary(){
  try{localStorage.setItem(profileStorageKey('gv-games'),JSON.stringify(games));storageFullWarned=false;}
  catch(error){
    console.error('[Storage] The library could not be stored on this PC',error);
    if(!storageFullWarned){storageFullWarned=true;setTimeout(()=>alert(t('Сховище лаунчера на цьому ПК переповнене. Зміни збережено в хмарі, але не локально — зроби резервну копію в налаштуваннях.')),0);}
  }
}
const save = (options={}) => {skipMergeOnce=false;games=schema.migrateGames(games);games.forEach(game=>{if(game.status==='Sessions')game.status='QuickPlay';if(typeof ensureGameSources==='function')ensureGameSources(game);(game.sessions||[]).forEach(session=>{if(!session.source)session.source=game.steamAppId?'steam':game.nintendoTitleId?'nintendo-sync':'manual';});});storeLocalLibrary();const undo=document.getElementById('undo-merge-btn');if(undo)undo.disabled=!localStorage.getItem(profileStorageKey('gv-last-merge-backup'));window.launcher?.trackSteamApps?.(games.map(g=>g.steamAppId).filter(Boolean));if(options.publish!==false)queueLibrarySync();};
// The guest site on the owner's server.
const PRG_SITE_HOST='prg.145-241-163-181.sslip.io';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
const getGame = id => games.find(g => g.id === id);
const PLATFORM_ICONS = {'PC':'🖥️','Nintendo Switch':'🎮','Nintendo 3DS':'🕹️','PS3':'🎯','Other':'📦'};
const THIS_YEAR = new Date().getFullYear();

function fmtTime(ms) {
  const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=s%60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}
function fmtHours(ms){const h=ms/3600000;const uk=currentLanguage==='uk';return h<1?Math.round(ms/60000)+(uk?' хв':'m'):h.toFixed(1)+(uk?' год':'h')}
// "2 год 31 хв": whole minutes, without a zero part.
function fmtDuration(ms){const total=Math.max(1,Math.round(ms/60000)),h=Math.floor(total/60),m=total%60,en=currentLanguage==='en';return[h?h+(en?'h':' год'):'',m?m+(en?'m':' хв'):''].filter(Boolean).join(' ');}
function fmtDateTime(ts){return ts?new Date(ts).toLocaleString(currentLanguage==='en'?'en-US':'uk-UA',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'—';}
function fmtDate(ts){if(!ts)return'—';return new Date(ts).toLocaleDateString(currentLanguage==='en'?'en-US':'uk-UA',{day:'2-digit',month:'short',year:'numeric'})}
function gameCountText(count){if(currentLanguage==='en')return `${count} ${count===1?'game':'games'}`;const mod10=count%10,mod100=count%100;return `${count} ${mod10===1&&mod100!==11?'гра':mod10>=2&&mod10<=4&&(mod100<12||mod100>14)?'гри':'ігор'}`;}
function sessionCountText(count){if(currentLanguage==='en')return `${count} ${count===1?'session':'sessions'}`;const mod10=count%10,mod100=count%100;return `${count} ${mod10===1&&mod100!==11?'сесія':mod10>=2&&mod10<=4&&(mod100<12||mod100>14)?'сесії':'сесій'}`;}
function getGameYear(g){return new Date(g.added||Date.now()).getFullYear()}

// YEAR HELPERS
function getAllYears() {
  const ys = new Set(games.map(g => getGameYear(g)));
  // Always include every year from 2020 to current year
  for (let y = 2020; y <= THIS_YEAR; y++) ys.add(y);
  return [...ys].sort();
}

function buildFilterBar() {
  // Year select
  const ysel = document.getElementById('f-bar-year');
  const years = getAllYears();
  // A remembered year or platform may no longer exist in the library.
  if(games.length&&yearFilter!=='all'&&!years.includes(yearFilter))yearFilter='all';
  if(games.length&&platformFilter!=='all'&&!games.some(game=>(game.platform||'Other')===platformFilter))platformFilter='all';
  const curY = yearFilter;
  ysel.innerHTML = '<option value="all">All years</option>'
    + years.map(yr => `<option value="${yr}" ${curY==yr?'selected':''}>${yr}</option>`).join('');
  // Platform select
  const psel = document.getElementById('f-bar-platform');
  const curP = platformFilter;
  const platforms = [...new Set(games.map(g=>g.platform).filter(Boolean))].sort();
  psel.innerHTML = '<option value="all">All platforms</option>'
    + platforms.map(p => `<option value="${p}" ${curP===p?'selected':''}>${PLATFORM_ICONS[p]||''} ${p}</option>`).join('');
  // Restore platform value
  psel.value = platformFilter;ysel.value=String(yearFilter);
  document.getElementById('f-bar-rating').value=ratingFilter;document.getElementById('f-bar-length').value=lengthFilter;
  const activeFilters=[yearFilter,ratingFilter,lengthFilter,platformFilter].filter(value=>value!=='all').length;
  const toggle=document.getElementById('filter-toggle');if(activeFilters)toggle.dataset.active=activeFilters;else delete toggle.dataset.active;
  // Active styling
  [ysel, document.getElementById('f-bar-rating'), document.getElementById('f-bar-length'), psel].forEach(sel => {
    sel.classList.toggle('active', sel.value !== 'all');
  });
  // Count label
  const count = getFilteredGames().length;
  const total = filter==='all'?games.length:games.filter(g=>g.status===filter).length;
  const fc = document.getElementById('filter-count');
  if(fc) fc.textContent = count < total ? `${count} / ${total}` : '';
}

function populateYearSelect(selectedYear) {
  const sel = document.getElementById('f-year');
  const years = getAllYears();
  sel.innerHTML = years.map(y => `<option value="${y}" ${y===selectedYear?'selected':''}>${y}</option>`).join('');
}

// FIREBASE
window.addEventListener('fb-ready', () => { initFb(FB_HARDCODED); });
function clearUserSyncRetry(){
  syncRetryQueue.clear();
}
function restoreCachedLibrary(){
  const finishPerf=perfMetrics.start('cachedLibraryRestore');
  const cachedGames=loadProfileGames();
  if(!cachedGames.length)return;
  games=cachedGames;buildFilterBar();renderGrid();updateStats();updateSessionBar();
  finishPerf(cachedGames.length);
}
function scheduleUserSyncRetry(user,reason='network'){
  syncRetryQueue.schedule(user,reason);
}
function retryUserSyncNow(){
  syncRetryQueue.retryNow(currentUser);
}
window.addEventListener('online',retryUserSyncNow);
window.addEventListener('offline',()=>{if(currentUser&&!syncActive)setSyncBadge('off');});
function initFb(cfg) {
  try {
    const {initializeApp,getFirestore,getAuth,onAuthStateChanged}=window._fbImports;
    fbApp=initializeApp(cfg,'gamevault');fbDb=getFirestore(fbApp);fbAuth=getAuth(fbApp);fbConfig=cfg;
    onAuthStateChanged(fbAuth,async user=>{
      syncGeneration++;documentGeneration=null;documentOrderIds=[];documentExpectedCount=0;sessionExpectedCount=0;
      clearUserSyncRetry();syncState.reset();syncActive=false;closeSyncConflict();clearTimeout(syncDebounceTimer);syncDebounceTimer=null;if(fbUnsub){fbUnsub();fbUnsub=null;}
      clearInterval(nintendoSyncTimer);nintendoProfileReady=false;nintendoAuthRequired=false;
      if(activeGameId)stopTimer(true);
      if(user&&user.uid!==PRG_OWNER_UID){
        deniedAccountLogin=true;
        currentUser=null;games=[];renderGrid();updateStats();updateSessionBar();
        try{await window._fbImports.signOut(fbAuth);}catch(error){deniedAccountLogin=false;console.warn('[Auth] Could not sign out denied account',error);showLogin();showAuthError(t('Цей PRG Account не має доступу до лаунчера.'));}
        return;
      }
      currentUser=user||null;games=[];renderGrid();updateStats();updateSessionBar();
      browserUi?.setUser(currentUser);
      if(user){restoreCachedLibrary();hideLogin();}
      document.getElementById('backlog-import-modal').classList.add('hidden');document.getElementById('backloggd-import-modal').classList.add('hidden');
      nintendoHistoryData=[];nintendoPendingNotice=[];nintendoIgnoredIds=new Set();nintendoNotifiedIds=new Set();
      nintendoIgnoredIds=new Set(JSON.parse(localStorage.getItem(profileStorageKey('gv-nintendo-ignored-v1'))||'[]'));
      nintendoNotifiedIds=new Set(JSON.parse(localStorage.getItem(profileStorageKey('gv-nintendo-notified-v1'))||'[]'));
      setNintendoLastSync(Number(localStorage.getItem(profileStorageKey('gv-nintendo-last-sync-v1'))||0));
      document.getElementById('nintendo-history-preview').innerHTML='';
      nintendoConnectBtn.disabled=false;nintendoConnectBtn.dataset.checking='0';nintendoConnectBtn.textContent='Підключити Nintendo Account';setNintendoSyncStatus('Не підключено');
      const status=await window.launcher?.setNintendoProfile?.(user?.uid||null);
      if(currentUser?.uid!==user?.uid)return;
      nintendoProfileReady=Boolean(user&&status);
      if(status?.connected){setNintendoSyncStatus('Nintendo Account авторизовано',true);nintendoConnectBtn.textContent='Завантажити play activity';nintendoConnectBtn.dataset.checking='2';startNintendoAutoSync();}
      updateProfileUI();if(user){await startUserSync(user);if(currentUser?.uid===user.uid){recoverInterruptedSessions();importN3dsPending();runPendingJumpLaunch();requestCoverThumbs();loadSteamArt().then(found=>{if(!found)return;renderGrid();if(detailId&&!document.getElementById('detail-modal').classList.contains('hidden'))openDetail(detailId);});}}else{setSyncBadge('off');showLogin();if(deniedAccountLogin){showAuthError(t('Цей PRG Account не має доступу до лаунчера.'));deniedAccountLogin=false;}}
    });
  } catch(e){setSyncBadge('err');}
}
function userLibraryRef(){return currentUser?window._fbImports.doc(fbDb,'users',currentUser.uid,'profile','library'):null;}
function legacyGamesRef(user=currentUser){return window._fbImports.collection(fbDb,'users',user.uid,'games');}
function userGamesRef(user=currentUser){return window._fbImports.collection(fbDb,'users',user.uid,'game-records');}
function userSessionsRef(user=currentUser){return window._fbImports.collection(fbDb,'users',user.uid,'session-records');}
const documentCache=window.createDocumentCache();
async function readDocumentLibrary(user=currentUser,orderIds=[],withCount=false,incremental=false){
  const finishPerf=perfMetrics.start('cloudLibraryRead');
  const {getDocsFromServer,query,where}=window._fbImports;
  const refs=[userGamesRef(user),userSessionsRef(user)];
  const fetchDocs=sources=>Promise.all(sources.map(source=>getDocsFromServer(source))).then(list=>list.map(snapshot=>snapshot.docs));
  const {result,read}=await documentCache.read({
    key:`${user.uid}:${documentGeneration}`,full:!incremental,
    fetchAll:()=>fetchDocs(refs),
    fetchSince:query&&where?since=>fetchDocs(refs.map(ref=>query(ref,where('ts','>=',since)))):null,
    check:(gameDocs,sessionDocs)=>{
      const current=docs=>docs.filter(item=>item.data()?.generation===documentGeneration).length;
      const count=current(gameDocs),sessionCount=current(sessionDocs);
      if(count<documentExpectedCount||sessionCount<sessionExpectedCount)throw new Error('Cloud game or session documents are incomplete.');
      return {games:schema.migrateGames(sessionTools.gamesFromDocuments(gameDocs,sessionDocs,documentGeneration,orderIds)),count,sessionCount};
    },
  });
  finishPerf(read);
  return withCount?result:result.games;
}
async function ensureDocumentLibrary(user,root,sourceGames){
  const {runTransaction,doc,writeBatch}=window._fbImports;
  let migrationGames=sourceGames;
  if(root?.storageMode===documentTools.MODE){
    const legacy=await window._fbImports.getDocsFromServer(legacyGamesRef(user));
    const count=legacy.docs.filter(item=>item.data()?.generation===root.documentGeneration).length;
    if(count<Number(root.documentCount||0))throw new Error('Previous game documents are incomplete.');
    migrationGames=schema.migrateGames(documentTools.gamesFromDocuments(legacy.docs,root.documentGeneration,root.orderIds||[]));
  }
  documentGeneration=await sessionTools.migrateSnapshot({runTransaction,db:fbDb,rootRef:userLibraryRef(),doc,writeBatch,uid:user.uid,root,games:migrationGames});
  const fresh=await window._fbImports.getDocFromServer(userLibraryRef());
  if(fresh.data()?.storageMode!==sessionTools.MODE||fresh.data()?.documentGeneration!==documentGeneration)throw new Error('Session migration was not confirmed by Firestore.');
  documentOrderIds=Array.isArray(fresh.data()?.orderIds)?fresh.data().orderIds:[];
  documentExpectedCount=Number(fresh.data()?.documentCount||0);
  sessionExpectedCount=Number(fresh.data()?.sessionDocumentCount||0);
  return fresh.data();
}
function updateSteamProfileUI(){
  const input=document.getElementById('steam-profile-url'),label=document.getElementById('steam-account-label'),status=document.getElementById('steam-account-status'),disconnect=document.getElementById('steam-disconnect-btn');
  const profile=currentUser?localStorage.getItem(profileStorageKey('gv-steam-profile-url'))||'':'';
  if(input)input.value=profile;
  if(label)label.textContent=t(profile?'Steam-профіль підключено':'Steam-профіль не підключено');
  if(status)status.textContent=t(profile?'Профіль використовується для імпорту бібліотеки.':'Встав посилання нижче, щоб підключити профіль для імпорту.');
  if(disconnect){disconnect.disabled=!profile;disconnect.hidden=!profile;disconnect.title=t(profile?'Від’єднати Steam-профіль':'Немає підключеного Steam-профілю');}
}
function updateProfileUI(){const email=currentUser?.email||t('PRG Account не підключено');const label=document.getElementById('profile-email-label'),link=document.getElementById('profile-link');if(label)label.textContent=email;if(link)link.textContent=currentUser?`${PRG_SITE_HOST}/?u=${currentUser.uid}`:'Увійди, щоб створити персональне посилання';const publicToggle=document.getElementById('public-recap-toggle');if(publicToggle)publicToggle.checked=localStorage.getItem(profileStorageKey('gv-public-recap-v1'))!=='0';const libraryToggle=document.getElementById('public-library-toggle');if(libraryToggle)libraryToggle.checked=localStorage.getItem(profileStorageKey('gv-public-library-v1'))==='1';updateSteamProfileUI();const backloggdInput=document.getElementById('backloggd-profile-url');if(backloggdInput)backloggdInput.value=currentUser?localStorage.getItem(profileStorageKey('gv-backloggd-profile-url'))||'':'';}
function setSyncConflictResolving(resolving){
  syncConflictResolving=resolving;
  for(const id of ['sync-conflict-cloud','sync-conflict-local']){
    const button=document.getElementById(id);if(button)button.disabled=resolving;
  }
  const localButton=document.getElementById('sync-conflict-local');
  if(localButton)localButton.textContent=resolving?(currentLanguage==='en'?'Saving…':'Зберігаю…'):t('Залишити мої дані');
  document.getElementById('sync-conflict-modal')?.setAttribute('aria-busy',String(resolving));
}
function closeSyncConflict(){syncConflictRemote=null;setSyncConflictResolving(false);document.getElementById('sync-conflict-modal')?.classList.add('hidden');}
function renderLocalLibrary(){save({publish:false});buildFilterBar();renderGrid();updateStats();updateSessionBar();}
function openSyncConflict(remoteGames,remoteTs){
  syncConflictRemote={games:Array.isArray(remoteGames)?remoteGames:[],ts:Number(remoteTs||Date.now())};
  setSyncConflictResolving(false);
  const copy=document.getElementById('sync-conflict-copy');
  if(copy)copy.textContent=currentLanguage==='en'
    ?`Cloud: ${syncConflictRemote.games.length} games. This device: ${games.length} games. Choose which library to keep.`
    :`У хмарі ${syncConflictRemote.games.length} ігор, на цьому пристрої — ${games.length}. Обери, яку бібліотеку залишити.`;
  if(copy)copy.dataset.baseText=copy.textContent;
  document.getElementById('sync-conflict-modal')?.classList.remove('hidden');
  document.getElementById('sync-conflict-local')?.focus({preventScroll:true});
}
async function acceptRemoteSyncConflict(){
  if(!syncConflictRemote)return;
  const user=currentUser,expected=syncConflictRemote;
  try{
    const fresh=await window._fbImports.getDocFromServer(userLibraryRef());
    if(currentUser?.uid!==user?.uid)return;
    const remoteGames=documentGeneration?await readDocumentLibrary(user,documentOrderIds):fresh.exists()?schema.migrateGames(canonical.extractGames(fresh.data())):[];
    if(!syncTools.sameValue(remoteGames,expected.games)){openSyncConflict(remoteGames,Number(fresh.data()?.ts||0));return;}
    games=remoteGames;localStorage.setItem(profileStorageKey('gv-local-ts'),String(expected.ts));
    syncState.clearDirty();if(storeSyncBase(remoteGames))clearPendingLibrarySync();
    clearTimeout(syncDebounceTimer);syncDebounceTimer=null;renderLocalLibrary();closeSyncConflict();
  }catch(error){console.warn('[Sync] Could not verify cloud library before accepting it',error);setSyncBadge('err');}
}
async function keepLocalSyncConflict(){
  if(!syncConflictRemote||syncConflictResolving)return;
  const expected=syncConflictRemote,chosenLocal=canonical.clone(games);
  const chosenUid=currentUser?.uid,chosenRevision=libraryEditRevision;
  let uploaded=false;
  setSyncConflictResolving(true);
  try{
    uploaded=await pushToFb(expected.games,chosenLocal,chosenRevision);
    if(uploaded&&syncConflictRemote===expected)closeSyncConflict();
    else if(syncConflictRemote===expected){
      const copy=document.getElementById('sync-conflict-copy');
      if(copy)copy.textContent=(copy.dataset.baseText||copy.textContent)+(currentLanguage==='en'
        ?' Could not save the local library yet. Your data is still on this device; try again when sync is available.'
        :' Не вдалося зберегти локальну бібліотеку. Дані залишилися на цьому пристрої; спробуй ще раз, коли синхронізація доступна.');
    }
  }catch(error){
    console.warn('[Sync] Conflict resolution failed',error);
    if(syncConflictRemote===expected)setSyncBadge('err');
  }finally{
    if(!uploaded&&chosenUid&&currentUser?.uid===chosenUid&&libraryEditRevision===chosenRevision){
      games=schema.migrateGames(chosenLocal);renderLocalLibrary();
    }
    if(syncConflictRemote===expected)setSyncConflictResolving(false);
  }
}
async function startUserSync(user){
  if(navigator.onLine===false){syncActive=false;restoreCachedLibrary();scheduleUserSyncRetry(user,'offline at startup');return false;}
  if(!user?.uid||currentUser?.uid!==user.uid||!syncState.beginRetry())return false;
  if(fbUnsub){fbUnsub();fbUnsub=null;}const ref=userLibraryRef();const {getDocFromServer,onSnapshot,setDoc}=window._fbImports;
  let newProfile=false;
  try{
    const existing=await getDocFromServer(ref);
    if(currentUser?.uid!==user.uid)return;
    const migratedUid=localStorage.getItem('gv-account-migrated-v1');
    if(existing.exists()){
      // Existing accounts always load only their own cloud/local profile.
      localStorage.setItem('gv-account-migrated-v1',migratedUid||user.uid);
      const legacyRemote=existing.data(),localGames=loadProfileGames(),localTs=Number(localStorage.getItem(profileStorageKey('gv-local-ts'))||0);
      const remote=await ensureDocumentLibrary(user,legacyRemote,schema.migrateGames(canonical.extractGames(legacyRemote)));
      if(currentUser?.uid!==user.uid)return false;
      const remoteGames=await readDocumentLibrary(user,remote.orderIds||[]);
      if(currentUser?.uid!==user.uid)return false;
      const remoteTs=Number(remote.ts||0);
       const pending=hasPendingLibrarySync(),different=!syncTools.sameValue(localGames,remoteGames);
      if(pending&&different){
        const merged=syncTools.reconcileLibraries(loadSyncBase(),localGames,remoteGames);
        if(merged.conflict){games=localGames;syncState.markDirty();openSyncConflict(remoteGames,remoteTs);}
        else{games=schema.migrateGames(merged.games);syncState.markDirty();markPendingLibrarySync();}
      }else if(!pending&&different&&localGames.length&&localTs>remoteTs){
        // Older builds may have a newer local copy without a pending marker.
        // It is safer to ask than to infer that every cloud change is stale.
        games=localGames;syncState.markDirty();markPendingLibrarySync();openSyncConflict(remoteGames,remoteTs);
      }else{
        games=remoteGames;
        if(storeSyncBase(remoteGames))clearPendingLibrarySync();
        localStorage.setItem(profileStorageKey('gv-local-ts'),String(remoteTs));
        newProfile=!remote.onboardingDone&&!games.length;
      }
    }else{
      const localGames=loadProfileGames();
      if(migratedUid&&localGames.length){
        games=localGames;syncState.markDirty();markPendingLibrarySync();openSyncConflict([],0);
      }else{
        newProfile=true;
        // Legacy local data may be adopted once, by the first PRG account only.
        const firstProfile=!migratedUid;
        games=schema.migrateGames(firstProfile&&confirm('Перенести стару локальну бібліотеку в цей PRG Account?')?JSON.parse(localStorage.getItem('gv-games')||'[]'):localGames);
        const initialSnapshot={...canonical.buildCanonicalSnapshot({games,ownerUid:user.uid,ts:Date.now(),schemaVersion:schema.CURRENT_SCHEMA_VERSION,profile:{onboardingDone:false},integrations:{},statsDashboard:makeStatsDashboard()}),createdAt:Date.now(),onboardingDone:false};
        await setDoc(ref,initialSnapshot);
        await ensureDocumentLibrary(user,initialSnapshot,games);
        if(storeSyncBase(games))clearPendingLibrarySync();
        if(firstProfile)localStorage.setItem('gv-account-migrated-v1',user.uid);
      }
    }
    save({publish:false});buildFilterBar();renderGrid();updateStats();
  }
  catch(error){
    console.error('[Auth] Profile migration failed',error);
    if(currentUser?.uid===user.uid){restoreCachedLibrary();scheduleUserSyncRetry(user,'cloud profile unavailable');}
    return false;
  }finally{syncState.endRetry();}
  clearUserSyncRetry();
  let remoteRefresh=0;
  fbUnsub=onSnapshot(ref,snap=>{
    if(currentUser?.uid!==user.uid||snap.metadata?.fromCache||snap.metadata?.hasPendingWrites||syncState.snapshot().writing)return;
    if(!snap.exists()){if(games.length)openSyncConflict([],0);return;}
    const root=snap.data();
    if(root.storageMode!==sessionTools.MODE||root.documentGeneration!==documentGeneration){scheduleUserSyncRetry(user,'cloud library mode changed');return;}
    const refresh=++remoteRefresh;
    documentOrderIds=Array.isArray(root.orderIds)?root.orderIds:[];
    documentExpectedCount=Math.max(documentExpectedCount,Number(root.documentCount||0));
    sessionExpectedCount=Math.max(sessionExpectedCount,Number(root.sessionDocumentCount||0));
    readDocumentLibrary(user,documentOrderIds,false,true).then(remoteGames=>{
      if(refresh!==remoteRefresh||currentUser?.uid!==user.uid||syncState.snapshot().writing)return;
      const remoteTs=Number(root.ts||0);
       if(syncConflictRemote){if(!syncTools.sameValue(syncConflictRemote.games,remoteGames))openSyncConflict(remoteGames,remoteTs);return;}
       if(syncTools.sameValue(games,remoteGames))return;
      if(syncState.isDirty()||hasPendingLibrarySync()){
        const merged=syncTools.reconcileLibraries(loadSyncBase(),games,remoteGames);
        if(merged.conflict){openSyncConflict(remoteGames,remoteTs);return;}
        games=schema.migrateGames(merged.games);renderLocalLibrary();markPendingLibrarySync();
        pushToFb().catch(error=>console.warn('[Sync] Could not publish merged library',error));
        return;
      }
      games=remoteGames;storeSyncBase(remoteGames);localStorage.setItem(profileStorageKey('gv-local-ts'),String(remoteTs));renderLocalLibrary();
    }).catch(error=>{console.error('[Sync] Could not refresh game/session documents',error);scheduleUserSyncRetry(user,'incomplete cloud library');});
  },error=>{console.error('[Sync] Snapshot unavailable',error);syncActive=false;scheduleUserSyncRetry(user,'live sync unavailable');});
  syncActive=true;setSyncBadge('ok');updateProfileUI();setTimeout(()=>{if(currentUser?.uid!==user.uid||!syncActive||syncConflictRemote)return;pushToFb().catch(()=>{});},750);
  if(newProfile&&!games.length&&!localStorage.getItem(profileStorageKey('gv-steam-onboarding-done-v1')))setTimeout(showSteamOnboarding,450);
  return true;
}
async function pushToFb(forceLocalAgainst=null,forcedLocalGames=null,chosenRevision=null){
  if(!fbDb||!currentUser||(syncConflictRemote&&!forceLocalAgainst))return false;
  if(forceLocalAgainst&&syncConflictRemote?.games!==forceLocalAgainst)return false;
  const user=currentUser,generation=syncGeneration;
  if(forceLocalAgainst&&syncState.snapshot().writing){
    await syncState.waitForWrite();
    if(syncGeneration!==generation||currentUser?.uid!==user.uid||syncConflictRemote?.games!==forceLocalAgainst)return false;
  }
  if(forceLocalAgainst&&chosenRevision!==null&&libraryEditRevision!==chosenRevision)return false;
  const editRevision=libraryEditRevision;
  clearTimeout(syncDebounceTimer);syncDebounceTimer=null;
  syncState.markDirty();
  markPendingLibrarySync();
  if(!syncState.beginWrite()){syncState.requestWriteAgain();return false;}
  if(!syncActive){syncState.endWrite();scheduleUserSyncRetry(currentUser,'waiting to publish local changes');return false;}
  try{
    const{runTransaction,doc,setDoc}=window._fbImports,ref=userLibraryRef();
    const localGames=canonical.clone(forceLocalAgainst&&forcedLocalGames?forcedLocalGames:games),baseGames=loadSyncBase();
    const integrations={steamProfile:localStorage.getItem(profileStorageKey('gv-steam-profile-url'))||null,backloggdProfile:localStorage.getItem(profileStorageKey('gv-backloggd-profile-url'))||null,nintendoConnected:Boolean(nintendoProfileReady)};
    const profile={language:currentLanguage,theme:localStorage.getItem('gv-theme')||'neon',scale:localStorage.getItem('gv-ui-scale-v1')||localStorage.getItem('gv-ui-scale')||'1'};
    if(forceLocalAgainst){
      const latest=await readDocumentLibrary(user,documentOrderIds);
       if(!syncTools.sameValue(latest,forceLocalAgainst)){
        const conflict=new Error('Cloud library changed during conflict resolution.');
        conflict.code='sync-conflict';conflict.remoteGames=latest;conflict.remoteTs=Date.now();throw conflict;
      }
    }
    await sessionTools.commitChanges({runTransaction,db:fbDb,doc,uid:user.uid,
      generation:documentGeneration,baseGames:forceLocalAgainst||baseGames,localGames});
    const remote=await readDocumentLibrary(user,documentOrderIds,true,true);
    const mergedGames=remote.games;
    documentExpectedCount=Math.max(documentExpectedCount,remote.count);
    sessionExpectedCount=Math.max(sessionExpectedCount,remote.sessionCount);
    const ts=Date.now();
    const mergedIds=new Set(mergedGames.map(game=>String(game.id)));
    documentOrderIds=[...new Set([...localGames.map(game=>String(game.id)),...documentOrderIds])].filter(id=>mergedIds.has(id));
    await setDoc(ref,{ownerUid:user.uid,profile,integrations,orderIds:documentOrderIds,
      documentCount:documentExpectedCount,sessionDocumentCount:sessionExpectedCount,ts,
      statsDashboard:makeStatsDashboard(mergedGames)},{merge:true});
    const committed={games:mergedGames,ts};
    if(syncGeneration!==generation||currentUser?.uid!==user.uid)return false;
    localStorage.setItem(profileStorageKey('gv-local-ts'),String(committed.ts));
    const baseStored=storeSyncBase(committed.games);
    if(libraryEditRevision===editRevision){games=schema.migrateGames(committed.games);renderLocalLibrary();}
    else{
      const afterWrite=syncTools.reconcileLibraries(localGames,games,committed.games);
      if(afterWrite.conflict)openSyncConflict(committed.games,committed.ts);
      else{games=schema.migrateGames(afterWrite.games);renderLocalLibrary();}
    }
    await publishStatsDashboard(committed.ts,committed.games);
    if((!syncConflictRemote||forceLocalAgainst)&&!syncState.hasWriteAgain()&&libraryEditRevision===editRevision&&baseStored){syncState.clearDirty();clearPendingLibrarySync();}
    return true;
  }catch(e){
    if(syncGeneration!==generation)return false;
    if(e?.code==='sync-conflict'){
      try{
        const remoteGames=Array.isArray(e.remoteGames)?e.remoteGames:await readDocumentLibrary(user,documentOrderIds);
        openSyncConflict(schema.migrateGames(remoteGames),e.remoteTs||Date.now());return false;
      }catch(readError){console.error('[Sync] Could not load conflicting cloud library',readError);}
    }
    console.error('[Sync] Could not publish library or dashboard:',e);syncActive=false;scheduleUserSyncRetry(user,'could not publish changes');
    return false;
  }
  finally{
    if(syncGeneration===generation&&syncState.endWrite())queueLibrarySync();
  }
}
function setSyncBadge(s){const b=document.getElementById('sync-badge');if(!b)return;b.className='sync-badge report';b.textContent=t('Звіт');b.disabled=!currentUser;b.title=currentUser?t('Відкрити персональний звіт на PRGTracker'):t('Увійди, щоб відкрити звіт');if(s==='err')feedbackUi.announce(t('Помилка синхронізації'),{kind:'error'});else if(s==='ok')feedbackUi.announce(t('Синхронізовано'));}
async function openStatsReport(){
  if(!currentUser){showAuthError(t('Увійди в PRG Account, щоб відкрити звіт.'));showLogin();return;}
  const url=`https://${PRG_SITE_HOST}/?u=${encodeURIComponent(currentUser.uid)}`;
  if(window.launcher?.openExternal){await window.launcher.openExternal(url);return;}
  window.open(url,'_blank','noopener,noreferrer');
}

// Public web dashboard payload. The guest library needs its own opt-in;
// notes, account IDs, executable paths and raw sessions remain private.
function makeStatsDashboard(sourceGames=games){return window.createRecapUtils().buildStatsDashboard({games:sourceGames,now:Date.now()});}
async function publishStatsDashboard(ts,sourceGames=games,{forceLibraryChoice=false}={}){
  if(!fbDb||!syncActive||!currentUser)return;
  const {doc,deleteDoc,runTransaction}=window._fbImports;
  const ref=doc(fbDb,'public-dashboard',currentUser.uid);
  if(localStorage.getItem(profileStorageKey('gv-public-recap-v1'))==='0'){await deleteDoc(ref);return;}
  const recapUtils=window.createRecapUtils();
  const localChoice=localStorage.getItem(profileStorageKey('gv-public-library-v1'));
  const resolvedChoice=await runTransaction(fbDb,async transaction=>{
    const existing=await transaction.get(ref);
    const remoteChoice=existing.exists()?existing.data()?.publicLibraryEnabled:null;
    const libraryPublic=recapUtils.choosePublicLibraryConsent(remoteChoice,localChoice,forceLibraryChoice);
    transaction.set(ref,{...makeStatsDashboard(sourceGames),publicLibrary:libraryPublic?recapUtils.buildPublicLibrary(sourceGames):[],publicLibraryEnabled:libraryPublic,publicReviews:recapUtils.buildPublicReviews(sourceGames),updatedAt:ts||Date.now(),profileId:currentUser.uid},{merge:true});
    return libraryPublic?'1':'0';
  });
  localStorage.setItem(profileStorageKey('gv-public-library-v1'),resolvedChoice);
  updateProfileUI();
}

// RAWG
async function requestRawg(query,pageSize){
  const owner=currentUser;
  if(!owner||!window.launcher?.searchRawg)throw new Error('RAWG_UNAVAILABLE');
  const token=await owner.getIdToken();
  if(owner!==currentUser)throw new Error('ACCOUNT_CHANGED');
  const result=await window.launcher.searchRawg(query,pageSize,token);
  if(owner!==currentUser||result?.error||!Array.isArray(result?.results))throw new Error(result?.error||'RAWG_UNAVAILABLE');
  return result;
}
async function searchRAWG(q){
  const original=String(q||'').trim();
  const queries=[...new Set([original,normalizeRawgSearchTitle(original)].filter(Boolean))];
  try{
    for(const query of queries){
      const data=await requestRawg(query,8);
      if(Array.isArray(data?.results)&&data.results.length)return data;
    }
    return {results:[]};
  }catch{return null;}
}
function showSearchResults(data){
  const box=document.getElementById('search-results');
  if(data===null){box.innerHTML='<div class="sr-msg">RAWG тимчасово недоступний. Перевір з’єднання і спробуй ще раз.</div>';box.classList.remove('hidden');return;}
  if(!data||!data.results||!data.results.length){box.innerHTML='<div class="sr-msg">Ігор не знайдено. Спробуй іншу назву.</div>';box.classList.remove('hidden');return;}
  box.innerHTML='';
  data.results.forEach(g=>{
    const item=document.createElement('button');item.type='button';item.className='sr-item';
    const year=g.released?g.released.slice(0,4):'';
    const fallback=()=>{const cover=document.createElement('div');cover.className='sr-thumb-fb';cover.textContent=String(g.name||'').slice(0,2).toUpperCase();return cover;};
    if(g.background_image){const image=document.createElement('img');image.className='sr-thumb';image.src=g.background_image;image.loading='lazy';image.alt='';image.onerror=()=>image.replaceWith(fallback());item.appendChild(image);}else item.appendChild(fallback());
    const info=document.createElement('div');const name=document.createElement('div');name.className='sr-name';name.textContent=g.name;info.appendChild(name);if(year){const released=document.createElement('div');released.className='sr-year';released.textContent=year;info.appendChild(released);}item.appendChild(info);
    item.onclick=async()=>{
      document.getElementById('f-title').value=g.name;
      document.getElementById('f-search').value=g.name;
      if(g.background_image){document.getElementById('f-cover').value=g.background_image;showCoverPreview(g.background_image);}
      const chips=document.getElementById('rawg-chips');
      const all=[...(g.genres||[]).map(x=>x.name),...(g.tags||[]).slice(0,6).map(x=>x.name)];
      if(all.length){chips.style.display='none';chips.innerHTML='';chips.dataset.genres=JSON.stringify((g.genres||[]).map(x=>x.name));chips.dataset.tags=JSON.stringify((g.tags||[]).slice(0,10).map(x=>x.name));}
      chips.dataset.steamAppId='';

      box.classList.add('hidden');
      // Fetch Steam App ID from Steam Store search API (no key needed)
      try{
        const q=encodeURIComponent(g.name);
        const r=await fetch(`https://store.steampowered.com/api/storesearch/?term=${q}&l=english&cc=US`);
        if(r.ok){
          const d=await r.json();
          const items=d.items||[];
          // Find best match by name (case-insensitive exact or first result)
          const match=items.find(i=>i.name.toLowerCase()===g.name.toLowerCase())||items[0];
          const appid=match?.id||'';
          chips.dataset.steamAppId=String(appid);

          if(appid){console.log('[Steam] AppID found:',appid,'for',g.name);const f=document.getElementById('f-steam-appid');if(f)f.value=appid;}
          else console.warn('[Steam] AppID not found for',g.name);
        }
      }catch(e){console.warn('[Steam] Could not fetch AppID:',e);}
    };
    box.appendChild(item);
  });
  box.classList.remove('hidden');
}
function showCoverPreview(url){const img=document.getElementById('cover-preview'),cl=document.getElementById('cover-clear');if(url){img.src=url;img.classList.add('show');cl.style.display='inline';}else{img.src='';img.classList.remove('show');cl.style.display='none';}}

// TIMER
// INTERRUPTED SESSIONS: the running session leaves a mark every few seconds.
// If the launcher is killed (power loss, crash, Windows shutdown), the next
// start turns the last mark into a finished session, for the same account.
const SESSION_KEYS=['gv-active','gv-start','gv-active-source','gv-active-uid','gv-beat','gv-paused'];
const INTERRUPTED_KEY='gv-interrupted-v1';
function loadInterruptedSessions(){try{const list=JSON.parse(localStorage.getItem(INTERRUPTED_KEY)||'[]');return Array.isArray(list)?list:[];}catch{return [];}}
function beatSession(force=false){
  const now=Date.now();
  if(!activeGameId||(!force&&now-activeBeat<15000))return;
  activeBeat=now;
  try{localStorage.setItem('gv-beat',String(now));localStorage.setItem('gv-paused',String(activePaused));}catch{}
}
function captureInterruptedSession(){
  const read=key=>localStorage.getItem(key);
  const item={gameId:read('gv-active'),start:Number(read('gv-start')),end:Number(read('gv-beat')),paused:Number(read('gv-paused'))||0,source:read('gv-active-source')==='steam'?'steam':'manual',uid:read('gv-active-uid')||''};
  // Without a mark (an older version) the end is unknown: nothing is invented.
  if(item.gameId&&item.uid&&item.start>0&&item.end-item.start-item.paused>=1000)try{localStorage.setItem(INTERRUPTED_KEY,JSON.stringify([...loadInterruptedSessions(),item].slice(-10)));}catch{return;}
  SESSION_KEYS.forEach(key=>localStorage.removeItem(key));
}
function recoverInterruptedSessions(){
  if(!currentUser||!games.length||syncConflictRemote)return 0;
  const list=loadInterruptedSessions(),rest=[];
  let added=0;
  for(const item of list){
    if(item?.uid!==currentUser.uid){if(item?.end>Date.now()-30*86400000)rest.push(item);continue;}
    const game=getGame(item.gameId),dur=item.end-item.start-item.paused;
    if(!game||!(dur>=1000)||(game.sessions||[]).some(session=>session.start===item.start))continue;
    game.sessions=[...(game.sessions||[]),{start:item.start,end:item.end,dur,source:item.source}];
    game.playtime=(game.playtime||0)+dur;
    game.lastPlayed=Math.max(Number(game.lastPlayed)||0,item.end);
    added++;
  }
  if(list.length)try{if(rest.length)localStorage.setItem(INTERRUPTED_KEY,JSON.stringify(rest));else localStorage.removeItem(INTERRUPTED_KEY);}catch{}
  if(added){save();pushToFb().catch(()=>{});renderGrid();updateStats();}
  return added;
}
// Sleep is not play time for a game on this PC. A timer kept by hand for a
// console game goes on: the console does not sleep with the PC.
function excludeSleep(from,to){
  const game=getGame(activeGameId);
  if(!game||!activeStart||!(to>from))return;
  if(activeSource==='manual'&&!game.steamAppId&&!game.localExecutable&&(game.platform||'PC')!=='PC')return;
  activePaused+=Math.max(0,to-Math.max(from,activeStart));
  beatSession(true);
  updateMiniBar();renderGrid();
}
window.launcher?.onSlept?.(({from,to})=>excludeSleep(Number(from),Number(to)));
function startTimer(gameId,source='manual'){
  const game=getGame(gameId);if(!game)return;
  if(activeGameId&&activeGameId!==gameId)stopTimer(true);
  if(activeGameId===gameId)return;
  activeGameId=gameId; activeStart=Date.now();activeSource=source;activePaused=0;activeBeat=0;
  try{localStorage.setItem('gv-active',activeGameId); localStorage.setItem('gv-start',String(activeStart));localStorage.setItem('gv-active-source',activeSource);localStorage.setItem('gv-active-uid',currentUser?.uid||'');}catch(error){console.warn('[Session] Could not store the running session',error);}
  beatSession();
  const idx=games.findIndex(g=>g.id===gameId);
  if(idx>0){const[g]=games.splice(idx,1);games.unshift(g);}
  const changedStatus=game.status==='Backlog';
  if(changedStatus){game.status='Playing';addGameHistory(game,'status',{from:'Backlog',to:'Playing'},source);}
  save();
  if(changedStatus)pushToFb().catch(error=>console.warn('[Sync] Status update failed',error));
  clearInterval(timerInterval); timerInterval=setInterval(tickTimer,500);
  updateSessionBar(); renderGrid();updateStats();
}
// ── COMPANION PROGRAMS ────────────────────────────────────────────────────
// Programs started together with a game (Path of Building, Awakened PoE Trade
// with Path of Exile). Stored on the game; the main process launches them
// through the same approval rules as a local game and skips one already open.
const companionErrors=new Map();
function companionName(filePath){return String(filePath||'').split(/[\\/]/).pop().replace(/\.exe$/i,'')||'Program';}
async function launchCompanionsFor(game){
  const list=Array.isArray(game?.companions)?game.companions:[];
  if(!list.length||!window.launcher?.launchCompanion)return;
  for(const app of list){
    let result=null;
    try{result=await window.launcher.launchCompanion({gameId:game.id,executable:app.path,closeWithGame:app.closeWithGame===true});}catch(error){result={action:'error',message:error.message};}
    if(result?.action==='error')companionErrors.set(app.id,result.code==='unsupported-type'?'unsupported':'missing');
    else companionErrors.delete(app.id);
  }
  if(detailId===game.id)renderCompanions(game);
  const failed=list.filter(app=>companionErrors.has(app.id)).map(app=>app.name);
  if(failed.length)feedbackUi.announce(t('Не вдалося запустити: ')+failed.join(', '),{kind:'error'});
}
function renderCompanions(game){
  const list=document.getElementById('d-companions');if(!list||!game)return;
  list.replaceChildren(...(Array.isArray(game.companions)?game.companions:[]).map(app=>{
    const row=document.createElement('div');row.className='companion-row';
    const info=document.createElement('div');info.style.minWidth='0';
    const name=document.createElement('div');name.className='companion-name';name.textContent=app.name;
    const where=document.createElement('div');where.className='companion-path';where.textContent=app.path;where.title=app.path;
    info.append(name,where);
    const error=companionErrors.get(app.id);
    if(error){const note=document.createElement('div');note.className='companion-error';note.textContent=t(error==='unsupported'?'Лише .exe — вибери програму заново':'Не знайдено на цьому ПК');info.append(note);}
    const close=document.createElement('label');close.className='companion-close';
    const check=document.createElement('input');check.type='checkbox';check.checked=app.closeWithGame===true;
    check.onchange=()=>{app.closeWithGame=check.checked;save();};
    close.append(check,document.createTextNode(t('Закривати з грою')));
    const remove=document.createElement('button');remove.type='button';remove.className='companion-remove';remove.textContent='✕';
    remove.title=t('Прибрати програму');remove.setAttribute('aria-label',`${t('Прибрати програму')}: ${app.name}`);
    remove.onclick=()=>{game.companions=game.companions.filter(item=>item.id!==app.id);companionErrors.delete(app.id);save();renderCompanions(game);};
    row.append(info,close,remove);
    return row;
  }));
}
async function addCompanion(gameId){
  const game=getGame(gameId);if(!game||guestBlock()||!window.launcher?.chooseExecutable)return;
  const result=await window.launcher.chooseExecutable();
  if(!result||result.canceled||!result.path)return;
  const key=result.path.toLowerCase();
  if(key===String(game.localExecutable||'').toLowerCase())return;
  if(!Array.isArray(game.companions))game.companions=[];
  if(game.companions.some(app=>String(app.path).toLowerCase()===key))return;
  game.companions.push({id:`c${Date.now().toString(36)}${Math.random().toString(36).slice(2,6)}`,path:result.path,name:companionName(result.path),closeWithGame:false});
  save();renderCompanions(game);
}

async function launchAndTrack(gameId){
  const game=getGame(gameId);
  if(!game)return;

  if(game.localExecutable&&window.launcher?.launchLocalGame){
    try{const result=await window.launcher.launchLocalGame({executable:game.localExecutable,workingDirectory:game.workingDirectory||'',arguments:game.launchArguments||''});if(result?.action==='requested'){startTimer(gameId,'local');launchCompanionsFor(game);return;}if(result?.action==='cancelled')return;alert(result?.code==='unsupported-type'?t('Лаунчер запускає лише .exe. Відкрий картку гри й вибери .exe заново.'):(result?.message||'Не вдалося запустити гру з пристрою.'));}catch(error){console.error('[Local] Launch failed:',error);alert('Не вдалося запустити гру з пристрою.');}return;
  }

  // Games without an App ID remain usable as a manual timer.
  if(!game.steamAppId || !window.launcher?.isElectron){startTimer(gameId);return;}
  // Installed Steam games should launch immediately from the card. The setup
  // page is only needed when Steam still has to install or prepare the game.
  try{
    const status=await window.launcher.installStatus(game.steamAppId);
    if(status?.state==='ready'){
      const result=await window.launcher.launchGame(game.steamAppId);
      if(result?.action==='requested'){launchCompanionsFor(game);return;}
      alert(result?.message||'Не вдалося запустити гру через Steam.');
      return;
    }
  }catch(error){console.error('[Steam] Direct launch check failed:',error);}
  openSteamSetup(gameId);
}
function showSteamPage(){
  document.querySelectorAll('.main-tab').forEach(b=>b.classList.remove('active'));
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.getElementById('page-steam-setup').classList.add('active');
}
function closeSteamSetup(){
  clearInterval(steamSetupInterval);steamSetupInterval=null;steamSetupGameId=null;
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.getElementById('page-library').classList.add('active');
  document.querySelector('.main-tab[data-page="library"]')?.classList.add('active');
}
function fmtSteamBytes(value){
  if(!Number.isFinite(value))return'';
  const units=['B','KB','MB','GB'];let i=0,n=value;while(n>=1024&&i<units.length-1){n/=1024;i++;}return `${n.toFixed(i?1:0)} ${units[i]}`;
}
function renderActionState(container,{title,detail,actions=[]}){
  const state=document.createElement('div');state.className='empty-action-state';
  const heading=document.createElement('strong');heading.textContent=t(title);state.appendChild(heading);
  if(detail){const copy=document.createElement('p');copy.textContent=t(detail);state.appendChild(copy);}
  if(actions.length){const controls=document.createElement('div');controls.className='empty-action-actions';actions.forEach(({label,onClick,primary=false})=>{const button=document.createElement('button');button.type='button';button.className=`btn ${primary?'btn-primary':'btn-ghost'} btn-sm`;button.textContent=t(label);button.addEventListener('click',onClick);controls.appendChild(button);});state.appendChild(controls);}
  container.replaceChildren(state);
}
// Live downloads from the main process (steam-downloads.js): every Steam app,
// in the library or not. Cards are kept and updated in place.
let steamDownloads={supported:false,list:[]};
const DOWNLOAD_PHASES={preparing:'Підготовка',downloading:'Завантажується',unpacking:'Розпакування',verifying:'Перевірка файлів',installing:'Встановлення',stopping:'Зупиняється',queued:'У черзі Steam',paused:'На паузі',stopped:'Зупинено в Steam',waiting:'Очікування Steam',done:'Готово'};
function fmtDownloadEta(seconds){
  if(!Number.isFinite(seconds))return'';
  const minutes=Math.ceil(seconds/60),uk=currentLanguage!=='en';
  if(seconds<60)return uk?'менше хвилини':'under a minute';
  if(minutes<60)return uk?`≈ ${minutes} хв`:`≈ ${minutes} min`;
  const hours=Math.floor(minutes/60);
  return uk?`≈ ${hours} год ${minutes%60} хв`:`≈ ${hours} h ${minutes%60} min`;
}
// "≈ 12.3 GB з 29.3 GB · 58 MB/с · ≈ 5 хв"
function downloadDetail(data){
  const parts=[],approx=data.estimated?'≈ ':'';
  if(data.total&&Number.isFinite(data.downloaded))parts.push(`${approx}${fmtSteamBytes(data.downloaded)} ${t('з')} ${fmtSteamBytes(data.total)}`);
  else if(data.total)parts.push(`${t('Усього')} ${fmtSteamBytes(data.total)}`);
  if(Number.isFinite(data.speed))parts.push(`${fmtSteamBytes(data.speed)}${currentLanguage==='en'?'/s':'/с'}`);
  if(Number.isFinite(data.eta)&&data.eta>0)parts.push(fmtDownloadEta(data.eta));
  return parts.join(' · ')||(data.phase==='done'?'':t('Steam ще не повідомив точний розмір'));
}
function downloadState(data){
  const phase=t(DOWNLOAD_PHASES[data.phase]||'Завантажується');
  if(!Number.isFinite(data.progress)||['done','waiting','preparing'].includes(data.phase))return phase;
  if(['verifying','installing'].includes(data.phase))return `${phase}…`;
  return `${phase} ${data.estimated?'≈ ':''}${data.progress}%`;
}
function downloadEntries(){
  const bySteam=new Map(games.filter(g=>g.steamAppId).map(g=>[String(g.steamAppId),g]));
  let list;
  if(steamDownloads.supported)list=steamDownloads.list.filter(item=>!isSteamAppIgnored(item.appId)).map(item=>({...item,game:bySteam.get(item.appId)||null}));
  // No live data (macOS): what Steam's files say about the library's games.
  else list=[...bySteam].map(([appId,game])=>({game,appId,...steamStatusCache.get(appId)})).filter(item=>item.state==='downloading').map(item=>({...item,phase:'downloading'}));
  const requested=getGame(steamSetupGameId);
  if(requested?.steamAppId&&steamStatusCache.get(String(requested.steamAppId))?.state==='waiting'&&!list.some(item=>item.appId===String(requested.steamAppId)))list.push({appId:String(requested.steamAppId),game:requested,phase:'waiting',progress:null});
  return list;
}
function downloadCard(item){
  // A game in the library opens its page; another app has none.
  const card=document.createElement(item.game?'button':'div');card.className='download-card';card.dataset.appId=item.appId;
  if(item.game)card.type='button';else card.classList.add('is-static');
  const part=(tag,className,parent)=>{const el=document.createElement(tag);el.className=className;parent.append(el);return el;};
  const head=part('div','download-card-head',card);part('div','download-card-title',head);part('div','download-card-state',head);
  const track=part('div','steam-progress-track',card);track.setAttribute('role','progressbar');track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');part('div','steam-progress-fill',track);
  part('div','steam-setup-detail',card);part('div','download-card-note',card);
  if(item.game)card.onclick=()=>openSteamSetup(item.game.id);
  return card;
}
function updateDownloadCard(card,item){
  const set=(selector,text)=>{const el=card.querySelector(selector);if(el.textContent!==text)el.textContent=text;};
  const title=item.game?.title||item.name||`Steam App ${item.appId}`,state=downloadState(item);
  set('.download-card-title',title);set('.download-card-state',state);set('.steam-setup-detail',downloadDetail(item));
  set('.download-card-note',[item.update?t('Оновлення гри'):'',item.game?'':t('Немає в бібліотеці')].filter(Boolean).join(' · '));
  const known=Number.isFinite(item.progress),track=card.querySelector('.steam-progress-track');
  card.querySelector('.steam-progress-fill').style.width=known?`${item.progress}%`:'0%';
  if(known)track.setAttribute('aria-valuenow',String(item.progress));else track.removeAttribute('aria-valuenow');
  track.setAttribute('aria-label',title);track.setAttribute('aria-valuetext',state);
  card.classList.toggle('is-unknown',!known&&['preparing','downloading','unpacking'].includes(item.phase));
  card.classList.toggle('is-idle',['paused','queued','stopped','waiting'].includes(item.phase));
}
async function refreshDownloads(){
  try{const result=await window.launcher?.getSteamDownloads?.();if(result)steamDownloads={supported:Boolean(result.supported),list:Array.isArray(result.list)?result.list:[]};}catch(error){console.warn('[Downloads] Could not read Steam state:',error);}
  renderDownloadsPage();
}
function renderDownloadsPage(){
  const list=document.getElementById('download-list'),entries=downloadEntries();
  if(!entries.length){
    if(list.dataset.state===`empty-${currentLanguage}`)return;
    list.replaceChildren();renderActionState(list,{title:'Немає активних завантажень',detail:'Коли Steam почне завантаження, прогрес з’явиться тут.',actions:[{label:'Перевірити знову',onClick:refreshDownloads},{label:'До бібліотеки',onClick:()=>setMainPage('library'),primary:true}]});
    list.dataset.state=`empty-${currentLanguage}`;return;
  }
  list.dataset.state='cards';
  const old=new Map([...list.querySelectorAll('.download-card')].map(card=>[card.dataset.appId,card]));
  const cards=entries.map(item=>{let card=old.get(item.appId);if(card&&(card.tagName==='BUTTON')!==Boolean(item.game))card=null;card=card||downloadCard(item);updateDownloadCard(card,item);return card;});
  // Moving a card would drop its keyboard focus, so only a changed order does.
  if(cards.length!==list.children.length||cards.some((card,index)=>list.children[index]!==card))list.replaceChildren(...cards);
}
let backlogImportGames=[];
async function getSteamStoreGames(appIds){
  // Main-process lookup bypasses the renderer's browser/CORS restrictions and
  // is intentionally the preferred path for the BACKLOG importer.
  if(window.launcher?.getSteamStoreGames){
    try{
      const games=await window.launcher.getSteamStoreGames(appIds);
      if(Array.isArray(games)&&games.length){
        return games.map(game=>({appId:game.appId,title:game.title||`Steam game #${game.appId}`,cover:game.cover||null}));
      }
    }catch{}
  }
  const result=[];
  for(let i=0;i<appIds.length;i+=20){
    const chunk=appIds.slice(i,i+20);
    try{
      const response=await fetch(`https://store.steampowered.com/api/appdetails?appids=${chunk.join(',')}&l=english&cc=US`);
      const data=await response.json();
      chunk.forEach(appId=>{const app=data[String(appId)]?.data;result.push({appId,title:app?.name||`Steam game #${appId}`,cover:app?.header_image||null});});
    }catch{chunk.forEach(appId=>result.push({appId,title:`Steam game #${appId}`,cover:null}));}
  }
  return result;
}
function getBacklogImportRows(){return [...document.querySelectorAll('#backlog-import-list .backlog-import-row')];}
function updateBacklogImportButton(){
  const add=document.getElementById('backlog-import-add');
  const selected=getBacklogImportRows().filter(row=>row.querySelector('.backlog-import-check:not(:disabled)')?.checked).length;
  add.disabled=!selected;add.textContent=`Додати вибрані (${selected})`;
}
function filterBacklogImport(){
  const query=document.getElementById('backlog-import-search').value.trim().toLocaleLowerCase();
  const rows=getBacklogImportRows();let shown=0;
  rows.forEach(row=>{const match=!query||row.dataset.search.includes(query);row.classList.toggle('filtered-out',!match);if(match)shown++;});
  document.getElementById('backlog-import-match').textContent=rows.length?`Показано ${shown} з ${rows.length}`:'';
}
function setBacklogImportSelection(checked,onlyVisible=false){
  getBacklogImportRows().forEach(row=>{if(onlyVisible&&row.classList.contains('filtered-out'))return;const input=row.querySelector('.backlog-import-check');if(input&&!input.disabled)input.checked=checked;});
  updateBacklogImportButton();
}
function prepareBacklogImportControls(){
  const search=document.getElementById('backlog-import-search');search.value='';
  getBacklogImportRows().forEach(row=>{row.dataset.search=[row.querySelector('.backlog-import-name')?.textContent,row.querySelector('.backlog-import-id')?.textContent].filter(Boolean).join(' ').toLocaleLowerCase();row.querySelector('.backlog-import-check')?.addEventListener('change',updateBacklogImportButton);});
  filterBacklogImport();updateBacklogImportButton();
}

async function showBacklogImport(appIds,alreadyAdded=new Set(),newGameIds=new Set(appIds),providedGames=null){
  const owner=currentUser?.uid;
  const modal=document.getElementById('backlog-import-modal'),list=document.getElementById('backlog-import-list');
  modal.classList.remove('hidden');list.innerHTML='<div class="sr-msg">Завантаження даних Steam…</div>';
  document.getElementById('backlog-import-add').disabled=true;
  backlogImportGames=providedGames||await getSteamStoreGames(appIds);
  if(owner!==currentUser?.uid)return;
  list.innerHTML='';
  backlogImportGames.forEach(game=>{
    const exists=alreadyAdded.has(Number(game.appId));
    const row=document.createElement('label');row.className='backlog-import-row'+(exists?' already-added':'');
    row.innerHTML=`<img class="backlog-import-cover" src="${escapeHltbHtml(game.cover||'')}" alt="" loading="lazy"><input class="backlog-import-check" type="checkbox" ${exists?'disabled':'checked'} data-appid="${Number(game.appId)||0}"><div class="backlog-import-info"><div class="backlog-import-name"></div><div class="backlog-import-id">Steam App ID: ${Number(game.appId)||0}</div>${exists?'<div class="backlog-import-existing">Вже є у лаунчері</div>':''}</div><select class="form-select" ${exists?'disabled':''}><option value="Backlog">Backlog</option><option value="Playing">Playing</option><option value="Completed">Completed</option></select>`;
    row.querySelector('.backlog-import-cover').addEventListener('error',event=>{event.currentTarget.style.visibility='hidden';});
    row.querySelector('.backlog-import-name').textContent=game.title;list.appendChild(row);
  });
  const existingCount=backlogImportGames.filter(game=>alreadyAdded.has(Number(game.appId))).length;
  const newCount=backlogImportGames.filter(game=>newGameIds.has(Number(game.appId))&&!alreadyAdded.has(Number(game.appId))).length;
  document.getElementById('backlog-import-title').textContent=`У BACKLOG додалося ${newCount} нових ігор${existingCount?` · ${existingCount} уже є у лаунчері`:''}`;
  prepareBacklogImportControls();
}
async function syncSteamBacklog(collection){
  if(!currentUser || !syncActive)return;
  if(!collection?.found)return;
  const appIds=(collection.appIds||[]).map(Number);
  const snapshotKey=profileStorageKey('gv-steam-backlog-snapshot-v1');
  const savedSnapshot=localStorage.getItem(snapshotKey);
  let previous=[];try{previous=JSON.parse(savedSnapshot||'[]').map(Number);}catch{}
  localStorage.setItem(snapshotKey,JSON.stringify(appIds));
  // First contact is a baseline, not an import. Existing games may have sat in
  // BACKLOG for years; from this point we only prompt for future additions.
  if(savedSnapshot===null){localStorage.removeItem('gv-steam-backlog-ui-v2');return;}
  const known=new Set(previous);
  const alreadyAdded=new Set(games.map(game=>Number(game.steamAppId)).filter(Boolean));
  const newGames=appIds.filter(appId=>!known.has(appId)&&!alreadyAdded.has(appId));
  if(newGames.length)showBacklogImport(newGames,alreadyAdded,new Set(newGames));
}
async function refreshSteamSetup(){
  const game=getGame(steamSetupGameId);if(!game?.steamAppId)return;
  try{
    const data=await window.launcher.installStatus(game.steamAppId);
    if(steamSetupGameId!==game.id)return;
    const fill=document.getElementById('steam-progress-fill'),status=document.getElementById('steam-setup-status'),detail=document.getElementById('steam-setup-detail'),launch=document.getElementById('steam-launch-btn');
    if(data.state==='ready'){
      fill.style.width='100%';status.textContent='Гра готова до запуску';detail.textContent='Steam знайшов установлену гру';launch.disabled=false;launch.dataset.action='launch';launch.textContent='Запустити гру і таймер';clearInterval(steamSetupInterval);steamSetupInterval=null;return;
    }
    launch.disabled=true;launch.dataset.action='';launch.textContent='Гра ще не готова';
    if(data.state==='downloading'){
      steamSetupSawDownload=true;
      if(!steamSetupSteamHidden){window.launcher.hideSteamWindow();steamSetupSteamHidden=true;}
      status.textContent=data.phase?downloadState(data):data.progress===null?t('Steam готує завантаження…'):`${t('Завантажується')} ${data.progress}%`;
      fill.style.width=data.progress===null?'8%':`${data.progress}%`;
      detail.textContent=downloadDetail(data);
    }else if(data.state==='waiting'&&steamSetupSawDownload){
      fill.style.width='0%';status.textContent='Завантаження скасовано в Steam';detail.textContent='Steam прибрав гру з черги';launch.disabled=false;launch.dataset.action='retry';launch.textContent='Спробувати завантажити ще раз';clearInterval(steamSetupInterval);steamSetupInterval=null;
    }else if(data.state==='steam_not_found'){
      fill.style.width='0%';status.textContent='Steam не знайдено';detail.textContent='Встановіть Steam або запустіть його хоча б один раз';
    }else{
      fill.style.width='4%';status.textContent='Очікуємо, поки Steam почне встановлення…';detail.textContent='Запит на встановлення надіслано Steam';
    }
  }catch(error){console.error('[Steam] Status failed:',error);}
}
async function openSteamSetup(gameId){
  const game=getGame(gameId);if(!game?.steamAppId)return;
  clearInterval(downloadsInterval);downloadsInterval=null;clearInterval(steamSetupInterval);steamSetupGameId=gameId;steamSetupSawDownload=false;steamSetupSteamHidden=false;showSteamPage();
  document.getElementById('steam-setup-title').textContent=game.title;
  document.getElementById('steam-setup-status').textContent='Перевіряємо Steam…';
  document.getElementById('steam-setup-detail').textContent='';
  document.getElementById('steam-progress-fill').style.width='0%';
  const launch=document.getElementById('steam-launch-btn');launch.disabled=true;launch.textContent='Гра ще не готова';
  await refreshSteamSetup();
  const status=await window.launcher.installStatus(game.steamAppId);
  if(status.state==='waiting')await window.launcher.requestInstall(game.steamAppId);
  await refreshSteamSetup();
  if(steamSetupGameId===gameId&&status.state!=='ready')steamSetupInterval=setInterval(refreshSteamSetup,2000);
}
function stopTimer(silent){
  if(!activeGameId)return;
  clearInterval(timerInterval);
  const start=activeStart,elapsed=Math.max(0,Date.now()-timerBase()),game=getGame(activeGameId),source=activeSource;
  window.launcher?.closeCompanions?.(activeGameId);
  // The session is closed before anything is stored, so a failed write can
  // never make its time count twice.
  activeGameId=null;activeStart=null;activeSource='manual';activePaused=0;
  SESSION_KEYS.forEach(key=>localStorage.removeItem(key));
  // A session of a minute or more gets the mini-tab's "session ended" card.
  if(game&&elapsed>=60000){const main=game.hltb&&!game.hltb.hidden?Number(game.hltb.mainStoryMinutes):0;lastSessionSummary={id:`${game.id}:${start}`,title:game.title,dur:elapsed,total:(game.playtime||0)+elapsed,hltbPct:main>0?Math.round(((game.playtime||0)+elapsed)/(main*60000)*100):null,at:Date.now()};}
  if(game&&elapsed>1000){game.playtime=(game.playtime||0)+elapsed;if(!game.sessions)game.sessions=[];game.sessions.push({start,end:Date.now(),dur:elapsed,source:source==='steam'?'steam':'manual'});game.lastPlayed=Date.now();const _si=games.findIndex(g=>g.id===game.id);if(_si>0){const[_g]=games.splice(_si,1);games.unshift(_g);}save();pushToFb();}
  if(!silent){updateSessionBar();renderGrid();updateStats();}
}

// Steam apps the user chose never to be offered again (Wallpaper Engine and
// other tools that run all the time). Kept on this PC, across restarts.
const STEAM_IGNORED_KEY='gv-steam-ignored-v1';
function loadIgnoredSteamApps(){
  try{const list=JSON.parse(localStorage.getItem(STEAM_IGNORED_KEY)||'[]');return Array.isArray(list)?list.filter(item=>/^\d{1,10}$/.test(String(item?.id))).map(item=>({id:String(item.id),title:String(item.title||'').slice(0,200)})):[];}catch{return [];}
}
function saveIgnoredSteamApps(list){localStorage.setItem(STEAM_IGNORED_KEY,JSON.stringify(list));renderIgnoredSteamApps();}
const isSteamAppIgnored=id=>loadIgnoredSteamApps().some(item=>item.id===String(id));
function ignoreSteamApp(id,title){const list=loadIgnoredSteamApps().filter(item=>item.id!==String(id));list.push({id:String(id),title:String(title||'')});saveIgnoredSteamApps(list);}
function unignoreSteamApp(id){saveIgnoredSteamApps(loadIgnoredSteamApps().filter(item=>item.id!==String(id)));steamPromptedAppIds.delete(String(id));}
function renderIgnoredSteamApps(){
  const box=document.getElementById('steam-ignored-list');if(!box)return;
  const list=loadIgnoredSteamApps();
  document.getElementById('steam-ignored-empty').hidden=list.length>0;
  box.replaceChildren(...list.map(item=>{
    const row=document.createElement('div');row.className='steam-ignored-row';
    const name=document.createElement('span');name.className='steam-ignored-name';name.textContent=item.title||`Steam App ${item.id}`;
    const back=document.createElement('button');back.type='button';back.className='btn btn-ghost btn-sm';back.textContent=t('Пропонувати знову');back.setAttribute('aria-label',`${t('Пропонувати знову')}: ${item.title||item.id}`);
    back.onclick=()=>unignoreSteamApp(item.id);
    row.append(name,back);return row;
  }));
}

async function promptUnknownSteamGame(appId){
  const id=String(appId||'');if(!id||steamPromptedAppIds.has(id)||isSteamAppIgnored(id)||guestBlock())return;
  steamPromptedAppIds.add(id);
  try{
    const result=await window.launcher?.getSteamStoreGames?.([Number(id)]);const info=Array.isArray(result)?result[0]:null;if(!info?.title)return;
    const existing=games.find(item=>item.title&&normalizeBackloggdTitle(item.title)===normalizeBackloggdTitle(info.title));
    if(existing){existing.steamAppId=Number(id);existing.platforms=Array.isArray(existing.platforms)?existing.platforms:['PC'];if(!existing.platforms.includes('PC'))existing.platforms.push('PC');addGameSource(existing,{type:'steam',id,platform:'PC'});if(!existing.cover&&info.cover)existing.cover=info.cover;save();pushToFb();renderGrid();updateStats();if(!activeGameId)startTimer(existing.id,'steam');return;}
    const modal=document.getElementById('steam-discovered-modal');const title=document.getElementById('steam-discovered-title');const cover=document.getElementById('steam-discovered-cover');const time=document.getElementById('steam-discovered-time');const statusSelect=document.getElementById('steam-discovered-status');const add=document.getElementById('steam-discovered-add');const skip=document.getElementById('steam-discovered-skip');
    title.textContent=info.title;cover.src=info.cover||'';cover.style.visibility=info.cover?'visible':'hidden';time.textContent=t('Попередній час: перевіряємо Steam…');let previousMinutes=null;
    try{const profile=document.getElementById('steam-profile-url')?.value?.trim();if(currentUser&&profile){const token=await currentUser.getIdToken();const library=await window.launcher?.getSteamProfileLibrary?.(profile,token);const found=library?.games?.find(game=>String(game.appId)===id);if(found&&Number.isFinite(Number(found.minutes)))previousMinutes=Number(found.minutes);}}catch{}
    time.textContent=previousMinutes!=null?`${currentLanguage==='en'?'Previous playtime: ':'Попередній час: '}${Math.floor(previousMinutes/60)} год ${previousMinutes%60} хв`:t('Попередній час: дані Steam недоступні');modal.classList.remove('hidden');
    const close=()=>modal.classList.add('hidden');skip.onclick=close;document.getElementById('steam-discovered-ignore').onclick=()=>{ignoreSteamApp(id,info.title);close();};add.onclick=()=>{const now=Date.now();const selectedStatus=statusSelect.value||'Playing';const game={id:uid(),title:info.title,status:selectedStatus,platform:'PC',platforms:['PC'],cover:info.cover||null,notes:null,genres:[],tags:['Steam Activity'],rating:null,steamAppId:Number(id),steamLastSeenMinutes:previousMinutes,sources:[{type:'steam',id:id,platform:'PC'}],playtime:previousMinutes!=null?previousMinutes*60000:0,sessions:[],lastPlayed:now,added:now};games.unshift(game);addGameHistory(game,'added',null,'Steam Activity',now);save();pushToFb();buildFilterBar();renderGrid();updateStats();close();if(selectedStatus==='Playing'&&!activeGameId)startTimer(game.id,'steam');};
  }catch(error){console.warn('[Steam] Could not resolve unknown game',error);}
}
function trackSteamSession(status){
  const runningAppId=status?.appId?String(status.appId):null;
  const game=runningAppId&&games.find(item=>String(item.steamAppId)===runningAppId);
  if(!runningAppId){if(activeSource==='steam')stopTimer(false);return;}
  // A different Steam game replaces an auto-tracked session. A manual session
  // remains under the user's control and is never interrupted by this watcher.
  if(!game){if(activeSource==='steam')stopTimer(false);promptUnknownSteamGame(runningAppId);return;}
  if(activeGameId===game.id)return;
  if(activeGameId&&activeSource==='steam')stopTimer(true);
  if(!activeGameId)startTimer(game.id,'steam');
}
function tickTimer(){
  if(!activeGameId||!activeStart)return;
  const elapsed=Date.now()-timerBase();
  beatSession();
  // Update session banner timer
  const sbTimer=document.getElementById('sb-timer');
  if(sbTimer)sbTimer.textContent=fmtTime(elapsed);
  // Update card badge
  const badge=document.querySelector(`[data-id="${activeGameId}"] .card-timer-badge`);
  if(badge)badge.textContent=fmtTime(elapsed);
  const playingTimer=document.querySelector(`.playing-card[data-id="${activeGameId}"] .playing-timer`);
  if(playingTimer)playingTimer.textContent=fmtTime(elapsed);
  const detailTimer=document.getElementById('d-play-timer');
  if(detailTimer)detailTimer.textContent=fmtTime(elapsed);
}

// MINI-TAB: the session timer plus installed Steam games, most recently played
// first. The mini-tab counts the timer itself, so state is sent only on change.
const MINI_THEME_VARS=['--bg','--bg2','--bg3','--bg4','--border','--border2','--text','--text2','--text3','--accent','--accent2','--green','--coral','--focus'];
let lastMiniSignature='';
function miniTabGames(){
  return games
    .filter(game=>game.steamAppId&&steamStatusCache.get(String(game.steamAppId))?.state==='ready')
    .sort((a,b)=>(b.lastPlayed||0)-(a.lastPlayed||0)||String(a.title).localeCompare(String(b.title),'uk'))
    .map(game=>({id:game.id,title:game.title,appId:String(game.steamAppId),cover:game.cover||null,lastPlayed:game.lastPlayed||0,playtime:game.playtime||0,hltb:miniTabHltb(game.hltb)}));
}
// HowLongToBeat minutes for the mini-tab's progress bar; none when hidden or unmatched.
function miniTabHltb(hltb){
  if(!hltb||hltb.hidden)return null;
  const minutes=value=>Number.isFinite(Number(value))&&Number(value)>0?Number(value):null;
  const times={main:minutes(hltb.mainStoryMinutes),extra:minutes(hltb.mainExtraMinutes),full:minutes(hltb.completionistMinutes)};
  return times.main||times.extra||times.full?times:null;
}
function miniBarState(){
  const game=getGame(activeGameId);
  const style=getComputedStyle(document.documentElement);
  return {
    active:Boolean(activeGameId),gameId:activeGameId||null,title:game?.title||'',startedAt:activeStart?timerBase():0,activePlaytime:game?.playtime||0,
    signedIn:Boolean(currentUser),lang:currentLanguage,games:miniTabGames(),wrapped:pendingWrapped,session:lastSessionSummary,
    theme:Object.fromEntries(MINI_THEME_VARS.map(name=>[name,style.getPropertyValue(name).trim()]).filter(([,value])=>value))
  };
}
// WRAPPED: on the first launch of each day the mini-tab plays a short summary
// of the last seven days. Only the day the launcher was started counts, so a
// launcher left running overnight does not replay it at midnight.
const WRAPPED_LAUNCH_DAY=localDayKey();
let pendingWrapped=null;
// The last finished session, for the mini-tab's "session ended" card. `var`:
// stopTimer can run during start-up, before this line.
var lastSessionSummary=null;
let wrappedChecked=false;
function localDayKey(stamp=Date.now()){const d=new Date(stamp);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function checkDailyWrapped(){
  if(wrappedChecked||!currentUser||!games.length||localDayKey()!==WRAPPED_LAUNCH_DAY)return;
  wrappedChecked=true;
  const key=profileStorageKey('gv-wrapped-day');
  if(localStorage.getItem(key)===WRAPPED_LAUNCH_DAY)return;
  localStorage.setItem(key,WRAPPED_LAUNCH_DAY);
  pendingWrapped=window.createRecapUtils().buildWeeklyWrapped({games,now:Date.now()});
  // The mini-tab plays it once; drop it from the state afterwards.
  if(pendingWrapped)setTimeout(()=>{pendingWrapped=null;updateMiniBar();},5*60000);
}
// STEAM ART: Steam's local capsule and hero art per app id, with an accent
// colour (null: Steam has none cached). Asked for once per id. `var`, because
// updateMiniBar and renderGrid can run during start-up, before these lines.
var steamArt=new Map();
function artFor(game){return game?.steamAppId?steamArt.get(String(game.steamAppId))||null:null;}
var steamArtLoading=null;
// COVER THUMBS: card-sized local copies of remote covers, kept by the main
// process. The list of what is already on disk is read once at start-up; a
// cover fetched during this run is used from the next launch, so cards are not
// rebuilt while the user looks at them. `var` for the same reason as steamArt.
var coverThumbs=new Map();
window.launcher?.getCoverThumbs?.().then(found=>{
  Object.entries(found||{}).forEach(([url,file])=>{if(typeof file==='string'&&file.startsWith('file:'))coverThumbs.set(url,file);});
  if(coverThumbs.size&&games.length)renderGrid();
}).catch(()=>{});
function requestCoverThumbs(){
  const covers=[...new Set(games.map(game=>game.cover).filter(cover=>typeof cover==='string'&&cover.startsWith('https://')))];
  if(covers.length)window.launcher?.requestCoverThumbs?.(covers)?.catch(()=>{});
}
function loadSteamArt(){
  const ids=[...new Set(games.map(game=>game.steamAppId).filter(Boolean).map(String))].filter(id=>!steamArt.has(id));
  if(!ids.length||!window.launcher?.getSteamArt)return Promise.resolve(false);
  if(steamArtLoading)return steamArtLoading;
  steamArtLoading=window.launcher.getSteamArt(ids).then(found=>{ids.forEach(id=>steamArt.set(id,found?.[id]||null));return true;}).catch(()=>false).finally(()=>{steamArtLoading=null;});
  return steamArtLoading;
}
// The accent of a cover that is not local Steam art, read from the image when
// its server allows it (CORS); otherwise the theme's own accent stays.
var coverAccents=new Map();
function coverAccent(url){
  if(!url)return Promise.resolve(null);
  if(coverAccents.has(url))return coverAccents.get(url);
  const job=new Promise(resolve=>{const image=new Image();image.crossOrigin='anonymous';image.onload=()=>{try{const canvas=document.createElement('canvas');canvas.width=32;canvas.height=Math.max(1,Math.round(32*image.naturalHeight/image.naturalWidth));const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,canvas.width,canvas.height);resolve(window.PRGAccent.pickAccent(ctx.getImageData(0,0,canvas.width,canvas.height).data));}catch{resolve(null);}};image.onerror=()=>resolve(null);image.src=url;});
  coverAccents.set(url,job);return job;
}
async function gameAccent(game){return artFor(game)?.color||await coverAccent(game?.cover);}

// GAMEPAD MODE (couch-mode.js): the library full screen for the couch.
var couchMode=window.createCouchMode({
  getGames:()=>games,
  launch:id=>{if(!guestBlock())launchAndTrack(id);},
  getActiveId:()=>activeGameId,
  translate:t,
  fmtHours,
  setFullscreen:on=>window.launcher?.setCouchFullscreen?.(on),
  getArt:artFor,
  loadArt:loadSteamArt,
  getAccent:gameAccent,
  formatDate:fmtDate,
  openSwitch:()=>window.launcher?.openSwitchView?.(),
  setStatus:(id,status)=>{if(!guestBlock())setGameStatus(id,status);},
  onClose:()=>document.getElementById('couch-btn')?.focus({preventScroll:true}),
});
document.getElementById('couch-btn')?.addEventListener('click',()=>couchMode.open());

// TASKBAR JUMP LIST: the recently played games you can start from the
// taskbar (main/jump-list.js). Sent only when what it shows changes.
let lastJumpSignature='';
function updateJumpList(){
  if(!window.launcher?.updateJumpList||!currentUser)return;
  const en=currentLanguage==='en';
  const recent=games.filter(game=>Number(game.lastPlayed)>0&&(game.steamAppId||game.localExecutable)).sort((a,b)=>b.lastPlayed-a.lastPlayed).slice(0,7)
    .map(game=>({id:game.id,title:game.title,appId:game.steamAppId?String(game.steamAppId):'',executable:game.localExecutable||'',detail:`${fmtHours(game.playtime||0)} · ${en?'last played':'востаннє'} ${new Date(game.lastPlayed).toLocaleDateString(en?'en-US':'uk-UA',{day:'numeric',month:'short'})}`}));
  const payload={games:recent,category:t('Нещодавні ігри'),switchTitle:t('Switch на моніторі')};
  const signature=JSON.stringify(payload);
  if(signature===lastJumpSignature)return;
  lastJumpSignature=signature;
  window.launcher.updateJumpList(payload);
}
let pendingJumpLaunchId=null;
function launchFromJumpList(gameId){
  if(!currentUser||!games.length){pendingJumpLaunchId=gameId;return;}
  const game=getGame(gameId);
  if(!game||activeGameId===game.id||guestBlock()||(!game.steamAppId&&!game.localExecutable))return;
  launchAndTrack(game.id);
}
window.launcher?.onJumpLaunch?.(launchFromJumpList);
async function runPendingJumpLaunch(){const id=pendingJumpLaunchId||await window.launcher?.takeJumpLaunch?.();pendingJumpLaunchId=null;if(id)launchFromJumpList(id);}
function updateMiniBar(){
  checkDailyWrapped();
  updateJumpList();
  couchMode?.refresh();
  const state=miniBarState();
  const signature=JSON.stringify(state);
  if(signature===lastMiniSignature)return;
  lastMiniSignature=signature;
  window.launcher?.updateMiniBar?.(state);
  queueMiniTabHltb([state.gameId,...state.games.map(game=>game.id)]);
}
// HLTB is otherwise looked up only when a game's card is opened. The mini-tab
// asks for its games one at a time, running game first; cached matches and
// recent failures are skipped by maybeLookupHltb.
let miniHltbChain=Promise.resolve();
const miniHltbQueued=new Set();
function queueMiniTabHltb(ids){
  if(!currentUser)return;
  for(const id of ids){
    if(!id||miniHltbQueued.has(id))continue;
    const stored=getGame(id)?.hltb;
    if(stored&&(stored.id||stored.hidden))continue;
    miniHltbQueued.add(id);
    miniHltbChain=miniHltbChain.then(()=>{const game=getGame(id);return game?maybeLookupHltb(game):null;}).catch(()=>{}).finally(()=>miniHltbQueued.delete(id));
  }
}
function launchFromMiniTab(gameId){
  const game=getGame(gameId);
  if(!game?.steamAppId||activeGameId===game.id||guestBlock())return;
  launchAndTrack(game.id);
}

// RENDER
function coverEl(game){
  // A card without a cover uses Steam's wide hero art when it is cached.
  const hero=!game.cover&&artFor(game)?.hero;
  if(hero){const img=document.createElement('img');img.loading='lazy';img.decoding='async';img.src=hero;img.alt=game.title;img.onerror=()=>img.replaceWith(fallbackEl(game));return img;}
  // The local thumbnail when there is one; a broken one falls back to the cover itself.
  if(game.cover){const thumb=coverThumbs.get(game.cover);const img=document.createElement('img');img.loading='lazy';img.decoding='async';img.src=thumb||game.cover;img.alt=game.title;let retried=false;img.onerror=()=>{if(thumb&&!retried){retried=true;coverThumbs.delete(game.cover);img.src=game.cover;}else img.replaceWith(fallbackEl(game));};return img;}
  return fallbackEl(game);
}
function fallbackEl(game){const d=document.createElement('div');d.className='cover-fallback';const t=document.createElement('div');t.className='cover-fb-text';t.textContent=game.title.slice(0,2).toUpperCase();d.appendChild(t);return d;}

// How long a game is by HLTB Main Story, for the library length filter.
function hltbLengthBand(game){
  const minutes=game.hltb&&!game.hltb.hidden?Number(game.hltb.mainStoryMinutes):0;
  if(!(minutes>0))return 'unknown';
  return minutes<=300?'short':minutes<=1200?'medium':minutes<=3000?'long':'epic';
}
// The year, platform, rating and length filters, without the status tab and search.
function applyExtraFilters(list){
  if(yearFilter!=='all') list=list.filter(g=>getGameYear(g)===yearFilter);
  if(platformFilter!=='all') list=list.filter(g=>(g.platform||'Other')===platformFilter);
  if(ratingFilter==='rated') list=list.filter(g=>g.rating);
  else if(ratingFilter==='unrated') list=list.filter(g=>!g.rating);
  else if(ratingFilter!=='all'){const exact=parseInt(ratingFilter);list=list.filter(g=>g.rating===exact);}
  if(lengthFilter!=='all')list=list.filter(g=>hltbLengthBand(g)===lengthFilter);
  return list;
}
// RANDOM BACKLOG GAME: one game from the backlog that passes the filters, so
// "short" or "Switch" narrows the draw. A game is not repeated until every
// other one has been drawn.
let randomGameId=null,randomOpener=null;
const randomDrawn=new Set();
function drawRandomBacklogGame(){
  const pool=applyExtraFilters(games.filter(game=>game.status==='Backlog'));
  let fresh=pool.filter(game=>!randomDrawn.has(game.id));
  if(!fresh.length){randomDrawn.clear();fresh=pool.length>1?pool.filter(game=>game.id!==randomGameId):pool;}
  const game=fresh[Math.floor(Math.random()*fresh.length)]||null;
  if(game)randomDrawn.add(game.id);
  return {game,count:pool.length};
}
function showRandomBacklogGame(){
  const {game,count}=drawRandomBacklogGame();
  randomGameId=game?.id||null;
  const byId=id=>document.getElementById(id);
  const filtered=[yearFilter,platformFilter,ratingFilter,lengthFilter].some(value=>value!=='all');
  byId('random-cover').hidden=!game;
  byId('random-cover').replaceChildren(...(game?[coverEl(game)]:[]));
  byId('random-title').textContent=game?game.title:t(filtered?'У беклозі немає ігор за цими фільтрами':'Беклог порожній');
  const main=game?.hltb&&!game.hltb.hidden?Number(game.hltb.mainStoryMinutes):0;
  byId('random-meta').textContent=game?[game.platform,main>0?`HLTB ${fmtHours(main*60000)}`:'',game.playtime>0?`${t('награно')} ${fmtHours(game.playtime)}`:''].filter(Boolean).join(' · '):'';
  byId('random-scope').textContent=game?`${t(filtered?'Ігор у беклозі за фільтрами:':'Ігор у беклозі:')} ${count}`:'';
  // Only games the launcher itself can start; the rest are opened instead.
  byId('random-play').hidden=!(game&&(game.steamAppId||game.localExecutable));
  byId('random-open').hidden=!game;
  byId('random-again').hidden=count<2;
}
function openRandomBacklog(){
  randomOpener=document.activeElement;
  showRandomBacklogGame();
  document.getElementById('random-modal').classList.remove('hidden');
  const first=['random-play','random-open','random-close'].map(id=>document.getElementById(id)).find(button=>!button.hidden);
  first.focus({preventScroll:true});
}
function closeRandomBacklog(restoreFocus=true){
  document.getElementById('random-modal').classList.add('hidden');
  if(restoreFocus)randomOpener?.focus?.({preventScroll:true});
  randomOpener=null;
}
document.getElementById('random-backlog-btn').onclick=openRandomBacklog;
document.getElementById('random-again').onclick=()=>{showRandomBacklogGame();const pick=document.getElementById('random-pick');pick.classList.remove('is-rolling');void pick.offsetWidth;pick.classList.add('is-rolling');};
document.getElementById('random-open').onclick=()=>{const id=randomGameId;closeRandomBacklog();if(getGame(id))openDetail(id);};
document.getElementById('random-play').onclick=()=>{const id=randomGameId;closeRandomBacklog();if(getGame(id))launchAndTrack(id);};
document.getElementById('random-close').onclick=()=>closeRandomBacklog();
document.getElementById('random-modal').addEventListener('click',event=>{if(event.target===event.currentTarget)closeRandomBacklog();});
function getFilteredGames(){
  games.forEach(game=>{if(game.status==='Sessions')game.status='QuickPlay';});
  let list = filter==='all'?[...games]:games.filter(g=>g.status===filter);
  if(filter==='all'&&!showQuickPlay)list=list.filter(g=>g.status!=='QuickPlay');
  if(libraryQuery)list=list.filter(g=>g.title.toLocaleLowerCase().includes(libraryQuery));
  list=applyExtraFilters(list);
  if(librarySort==='time')list.sort((a,b)=>(b.playtime||0)-(a.playtime||0));
  else if(librarySort==='title')list.sort((a,b)=>a.title.localeCompare(b.title,'uk'));
  else if(librarySort==='added')list.sort((a,b)=>(b.added||0)-(a.added||0));
  else list.sort((a,b)=>(b.lastPlayed||0)-(a.lastPlayed||0));
  return list;
}
const GAME_STATUSES=['Backlog','Playing','Completed','QuickPlay'];
function closeQuickStatusMenu(){document.getElementById('quick-status-menu')?.remove();}
function setGameStatus(gameId,status){
  const game=getGame(gameId);if(!game||!GAME_STATUSES.includes(status)||game.status===status)return;
  const previous=game.status;game.status=status;addGameHistory(game,'status',{from:previous,to:status},'manual');save();pushToFb().catch(error=>console.warn('[Sync] Status update failed',error));
  buildFilterBar();renderGrid();updateStats();
  if(detailId===gameId&&document.getElementById('detail-modal').classList.contains('hidden')===false)openDetail(gameId);
}
function openGameMenu(gameId,x,y,opener,inDetail=false){
  closeQuickStatusMenu();
  const game=getGame(gameId);if(!game)return;
  const menu=document.createElement('div');menu.id='quick-status-menu';menu.className='quick-status-menu game-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label',game.title);
  const add=(label,action,active=false)=>{const button=document.createElement('button');button.type='button';button.setAttribute('role','menuitem');button.textContent=t(label);button.classList.toggle('active',active);button.onclick=event=>{event.stopPropagation();closeQuickStatusMenu();action();};menu.appendChild(button);};
  const line=()=>{const node=document.createElement('div');node.className='game-menu-line';node.setAttribute('role','separator');menu.appendChild(node);};
  if(inDetail){
    add('Змінити час',()=>editDetailTime());
    line();
    add('Видалити гру',()=>deleteDetailGame());
  }else{
  if(activeGameId===gameId)add('Завершити сесію',()=>stopTimer(false));
  else add(game.steamAppId||game.localExecutable?'Грати':'Запустити таймер',()=>launchAndTrack(gameId));
  add('Відкрити гру',()=>openDetail(gameId));
  add('Редагувати',()=>openEditModal(gameId));
  line();
  GAME_STATUSES.forEach(status=>add(status,()=>setGameStatus(gameId,status),status===game.status));
  }
  document.body.appendChild(menu);
  menu.style.left=`${Math.max(10,Math.min(window.innerWidth-menu.offsetWidth-10,x))}px`;
  menu.style.top=`${Math.max(10,Math.min(window.innerHeight-menu.offsetHeight-10,y))}px`;
  const items=[...menu.querySelectorAll('button')];
  menu.addEventListener('keydown',event=>{
    const index=items.indexOf(document.activeElement);
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();items[(index+(event.key==='ArrowDown'?1:items.length-1))%items.length].focus();}
    else if(event.key==='Escape'||event.key==='Tab'){event.preventDefault();event.stopPropagation();closeQuickStatusMenu();opener?.focus?.({preventScroll:true});}
  });
  items[0].focus({preventScroll:true});
}
function openQuickStatusMenu(gameId,anchor){
  closeQuickStatusMenu();
  const game=getGame(gameId);if(!game)return;
  const menu=document.createElement('div');menu.id='quick-status-menu';menu.className='quick-status-menu';menu.setAttribute('role','menu');
  GAME_STATUSES.forEach(status=>{const button=document.createElement('button');button.type='button';button.textContent=t(status);button.classList.toggle('active',status===game.status);button.onclick=event=>{event.stopPropagation();setGameStatus(gameId,status);closeQuickStatusMenu();};menu.appendChild(button);});
  document.body.appendChild(menu);
  const rect=anchor.getBoundingClientRect();const top=Math.min(window.innerHeight-menu.offsetHeight-10,rect.bottom+6);const left=Math.min(window.innerWidth-menu.offsetWidth-10,Math.max(10,rect.left));menu.style.top=`${Math.max(10,top)}px`;menu.style.left=`${left}px`;
}
function createStatusButton(game,detail=false){
  const status=GAME_STATUSES.includes(game.status)?game.status:'Backlog';
  if(game.status!==status)game.status=status;
  const badge=document.createElement('button');badge.type='button';badge.className=`card-status-badge status-control badge-${status.toLowerCase()}`;badge.textContent=t(status);badge.title=t('Змінити статус гри: ')+t(status);badge.setAttribute('aria-label',t('Змінити статус гри: ')+t(status));badge.dataset.status=status;
  if(detail)badge.classList.add('status-control-detail');
  else if(progressUtils.suggestStatus(game,{activeGameId})){const dot=document.createElement('span');dot.className='status-hint-dot';dot.setAttribute('aria-hidden','true');badge.appendChild(dot);badge.title+=' · '+t('Є підказка щодо статусу');badge.setAttribute('aria-label',badge.getAttribute('aria-label')+'. '+t('Є підказка щодо статусу'));}
  // The system tooltip: a drawn one is cut off by the edge of the card or banner.
  badge.onclick=event=>{event.stopPropagation();if(!guestBlock())openQuickStatusMenu(game.id,badge);};return badge;
}

// RECENTLY PLAYED: the running game, then the games with the latest sessions
// and those marked Playing, as wide cards above the grid, as many as fit one
// row. Shown for the whole library only, not for a search or a filter.
const PLAYING_CARD_MIN=300,PLAYING_GAP=18;
let playingRowCols=0;
function playingRowColumns(){const width=document.getElementById('playing-row')?.parentElement?.clientWidth||0;return width?Math.max(1,Math.min(4,Math.floor((width+PLAYING_GAP)/(PLAYING_CARD_MIN+PLAYING_GAP)))):0;}
function playingCard(game){
  const isActive=game.id===activeGameId,en=currentLanguage==='en';
  const card=document.createElement('article');card.className='playing-card'+(isActive?' is-playing':'');card.dataset.id=game.id;card.tabIndex=0;card.setAttribute('aria-label',game.title||'Game');
  card.onclick=()=>openDetail(game.id);
  card.onkeydown=event=>{if((event.key==='Enter'||event.key===' ')&&event.target===card){event.preventDefault();openDetail(game.id);}};
  const art=document.createElement('div');art.className='playing-card-art';
  const hero=artFor(game)?.hero;
  if(hero){const img=document.createElement('img');img.decoding='async';img.src=hero;img.alt='';img.onerror=()=>img.replaceWith(coverEl(game));art.appendChild(img);}else art.appendChild(coverEl(game));
  const info=document.createElement('div');info.className='playing-card-info';
  const title=document.createElement('div');title.className='playing-card-title';title.textContent=game.title;
  const meta=document.createElement('div');meta.className='playing-card-meta';
  if(isActive){meta.append(`● ${t('Зараз')} · `);const timer=document.createElement('span');timer.className='playing-timer';timer.textContent=fmtTime(Date.now()-timerBase());meta.appendChild(timer);}
  else meta.textContent=[game.lastPlayed?`${en?'last played':'востаннє'} ${new Date(game.lastPlayed).toLocaleDateString(en?'en-US':'uk-UA',{day:'numeric',month:'short'})}`:'',game.playtime?fmtHours(game.playtime):''].filter(Boolean).join(' · ')||t('Ще не грав');
  info.append(title,meta);
  const play=document.createElement('button');play.type='button';play.className='btn btn-primary btn-sm playing-card-play';
  play.textContent=t(isActive?'Пауза':game.steamAppId||game.localExecutable?'Грати':'Таймер');
  play.setAttribute('aria-label',t(isActive?'Пауза':game.steamAppId||game.localExecutable?'Грати':'Запустити таймер')+': '+game.title);
  play.onclick=event=>{event.stopPropagation();if(isActive)stopTimer(false);else if(!guestBlock())launchAndTrack(game.id);};
  card.append(art,info,play);
  return card;
}
function renderPlayingRow(){
  const section=document.getElementById('playing-row'),row=document.getElementById('playing-row-cards');if(!section||!row)return;
  const whole=filter==='all'&&!String(libraryQuery||'').trim()&&[yearFilter,ratingFilter,lengthFilter,platformFilter].every(value=>value==='all');
  const playing=whole?games.filter(game=>game.id===activeGameId||(Number(game.lastPlayed)>0||game.status==='Playing')&&(showQuickPlay||game.status!=='QuickPlay')).sort((a,b)=>(b.id===activeGameId)-(a.id===activeGameId)||(b.lastPlayed||0)-(a.lastPlayed||0)):[];
  playingRowCols=playingRowColumns()||playingRowCols||4;
  const shown=playing.slice(0,playingRowCols);
  section.hidden=!shown.length;
  // A few games share the row's width; a single one does not stretch across it.
  row.style.setProperty('--playing-cols',String(Math.min(playingRowCols,Math.max(shown.length,3))));
  row.replaceChildren(...shown.map(playingCard));
}
new ResizeObserver(()=>{const cols=playingRowColumns();if(cols&&cols!==playingRowCols)renderPlayingRow();}).observe(document.getElementById('page-library'));

function renderGrid(){
  const finishPerf=perfMetrics.start('gridRender');
  renderPlayingRow();
  const grid=document.getElementById('game-grid');
  const list=getFilteredGames();
  if(!list.length){
    if(!games.length){
      const steamConnected=Boolean(localStorage.getItem(profileStorageKey('gv-steam-profile-url')));
      renderActionState(grid,{title:'Твоя бібліотека поки порожня',detail:steamConnected?'Імпортуй ігри зі Steam або додай гру вручну.':'Додай першу гру або підключи Steam у налаштуваннях.',actions:[{label:'Додати гру',onClick:openAddSourceModal,primary:true},{label:steamConnected?'Імпортувати зі Steam':'Підключити Steam',onClick:steamConnected?()=>openSteamImport('profile'):()=>{settingsUi.setTab('integrations');openSettings();}}]});
    }
    else renderActionState(grid,{title:libraryQuery?'За цим пошуком ігор немає':'У цьому фільтрі поки порожньо',detail:'Скинь пошук і фільтри, щоб знову побачити бібліотеку.',actions:[{label:'Скинути фільтри',onClick:resetLibraryFilters,primary:true},{label:'Додати гру',onClick:openAddSourceModal}]});
    finishPerf(0);
    return;
  }
  libraryGrid.render(grid,list,new Set(games.map(game=>game.id)));
  finishPerf(list.length);
  updateMiniBar();
}

// Everything a game card displays. A card whose signature is unchanged is
// reused as is; the running timer badge is refreshed separately by tickTimer.
function gameCardSignature(game){
  return [currentLanguage,activeGameId===game.id?1:0,game.title,game.cover||'',game.status,game.platform||'',game.rating||0,game.playtime||0,(game.sessions||[]).length,game.steamAppId||'',game.localExecutable?1:0,progressUtils.suggestStatus(game,{activeGameId})?.kind||'',game.cover?'':artFor(game)?.hero||'',coverThumbs.get(game.cover)||''].join('\u0001');
}

function resetLibraryFilters(){
  libraryQuery='';yearFilter='all';ratingFilter='all';lengthFilter='all';platformFilter='all';filter='all';saveLibraryFilters();
  document.getElementById('library-search').value='';
  for(const id of ['f-bar-year','f-bar-rating','f-bar-length','f-bar-platform'])document.getElementById(id).value='all';
  if(games.length&&games.every(game=>game.status==='QuickPlay')){showQuickPlay=true;document.getElementById('quickplay-toggle').checked=true;localStorage.setItem('gv-show-quickplay-v1','1');}
  document.querySelectorAll('.filter-tab').forEach(button=>button.classList.toggle('active',button.dataset.filter==='all'));
  buildFilterBar();renderGrid();updateStats();
  document.getElementById('library-search').focus({preventScroll:true});
}

function updateSessionBar(){
  const banner=document.getElementById('session-banner');
  const header=document.getElementById('session-bar');
  if(activeGameId){
    const g=getGame(activeGameId);
    document.getElementById('sb-title').textContent=t('Now playing')+': '+(g?.title||'');
    banner.style.display='flex';
    header.classList.add('has-session');
  } else {
    banner.style.display='none';
    header.classList.remove('has-session');
    document.getElementById('sb-timer').textContent='00:00:00';
  }
  refreshOpenDetail();
  browserUi?.refreshGame();
  updateMiniBar();
}

// The number on each status tab (after the search and the extra filters) and
// the heading over the grid. A status no game has shows no tab.
function updateStats(){
  const matching=applyExtraFilters(libraryQuery?games.filter(game=>game.title.toLocaleLowerCase().includes(libraryQuery)):games);
  document.querySelectorAll('.library-status-tabs .filter-tab').forEach(tab=>{
    const status=tab.dataset.filter;
    const count=matching.filter(game=>status==='all'?showQuickPlay||game.status!=='QuickPlay':game.status===status).length;
    tab.querySelector('.filter-tab-count').textContent=games.length?count:'';
    tab.hidden=status==='QuickPlay'&&filter!==status&&!games.some(game=>game.status===status);
  });
  const list=getFilteredGames();
  document.querySelector('.library-heading').hidden=!list.length;
  document.getElementById('library-heading-title').textContent=t(libraryQuery?'Знайдено':filter==='all'?'Усі ігри':filter);
  document.getElementById('library-heading-time').textContent=fmtHours(list.reduce((sum,game)=>sum+(game.playtime||0),0));
}

// ADD/EDIT MODAL
function openAddModal(){
  editingId=null;editReturnToDetailId=null;selectedPlatform='PC';
  document.getElementById('modal-title').textContent=t('Add Game');
  ['f-search','f-title','f-cover','f-notes'].forEach(id=>document.getElementById(id).value='');
  selectedRating=0;
  document.getElementById('rawg-chips').dataset.steamAppId='';
  const fsai=document.getElementById('f-steam-appid');if(fsai)fsai.value='';
  document.getElementById('f-status').value='Backlog';
  document.getElementById('f-backlog-priority').value='Later';
  document.getElementById('search-results').classList.add('hidden');
  document.getElementById('rawg-chips').style.display='none';
  document.getElementById('rawg-chips').dataset.genres='[]';
  document.getElementById('rawg-chips').dataset.tags='[]';
  document.getElementById('local-executable-group').style.display='none';document.getElementById('f-executable').value='';document.getElementById('f-working-directory').value='';document.getElementById('f-launch-arguments').value='';
  showCoverPreview(''); setPlatformUI('PC'); setRatingUI(0);
  populateYearSelect(THIS_YEAR);
  document.getElementById('game-modal').classList.remove('hidden');
  document.getElementById('f-search').focus();
}
function openEditModal(id,returnToDetail=false){
  const game=getGame(id);if(!game)return;
  editingId=id;editReturnToDetailId=returnToDetail?id:null;selectedPlatform=game.platform||'PC';
  document.getElementById('modal-title').textContent=t('Edit Game');
  document.getElementById('f-search').value=game.title;
  document.getElementById('f-title').value=game.title;
  document.getElementById('f-status').value=game.status;
  document.getElementById('f-backlog-priority').value=game.backlogPriority||'Later';
  document.getElementById('f-cover').value=game.cover||'';
  document.getElementById('f-notes').value=game.notes||'';
  document.getElementById('f-executable').value=game.localExecutable||'';document.getElementById('f-working-directory').value=game.workingDirectory||'';document.getElementById('f-launch-arguments').value=game.launchArguments||'';document.getElementById('local-executable-group').style.display=game.localExecutable?'block':'none';
  const chips=document.getElementById('rawg-chips');
  chips.dataset.genres=JSON.stringify(game.genres||[]);
  chips.dataset.tags=JSON.stringify(game.tags||[]);
  chips.dataset.steamAppId=game.steamAppId||'';
  const sai=document.getElementById('f-steam-appid');if(sai)sai.value=game.steamAppId||'';
  chips.style.display='none';chips.innerHTML='';
  showCoverPreview(game.cover||''); setPlatformUI(game.platform||'PC'); setRatingUI(game.rating||0);
  populateYearSelect(getGameYear(game));
  document.getElementById('search-results').classList.add('hidden');
  document.getElementById('game-modal').classList.remove('hidden');
  if(returnToDetail)closeDetail(false);
  document.getElementById('f-search').focus({preventScroll:true});
}
function setPlatformUI(val){selectedPlatform=val;document.querySelectorAll('.platform-opt').forEach(el=>el.classList.toggle('selected',el.dataset.val===val));}
function setRatingUI(val){
  selectedRating=val;
  document.querySelectorAll('.rating-btn').forEach(btn=>{
    const bv=parseInt(btn.dataset.val);
    btn.classList.toggle('active', bv>0 && bv===val);
  });
}
function closeModal(preserveDetailFocus=false){const fromDetail=Boolean(editReturnToDetailId);editReturnToDetailId=null;document.getElementById('game-modal').classList.add('hidden');document.getElementById('search-results').classList.add('hidden');if(fromDetail&&preserveDetailFocus!==true)closeDetail();}
function saveModal(){
  const title=document.getElementById('f-title').value.trim();
  if(!title){document.getElementById('f-title').focus();return;}
  const chips=document.getElementById('rawg-chips');
  const genres=JSON.parse(chips.dataset.genres||'[]');
  const tags=JSON.parse(chips.dataset.tags||'[]');
  const manualAppId=parseInt(document.getElementById('f-steam-appid')?.value)||null;
  const steamAppId=manualAppId||(chips.dataset.steamAppId?parseInt(chips.dataset.steamAppId)||null:null);
  const yr=parseInt(document.getElementById('f-year').value)||THIS_YEAR;
  const status=document.getElementById('f-status').value;
  const localExecutable=document.getElementById('f-executable')?.value.trim()||null;
  const workingDirectory=document.getElementById('f-working-directory')?.value.trim()||null;
  const launchArguments=document.getElementById('f-launch-arguments')?.value.trim()||null;
  const d={title,status,platform:selectedPlatform,cover:document.getElementById('f-cover').value.trim()||null,notes:document.getElementById('f-notes').value.trim()||null,genres,tags,rating:selectedRating||null,steamAppId,localExecutable,workingDirectory,launchArguments,backlogPriority:status==='Backlog'?document.getElementById('f-backlog-priority').value:'Later'};
  let savedGameId=editingId;
  if(editingId){
    const g=getGame(editingId);
    const previousStatus=g.status,previousTitle=g.title;
    Object.assign(g,d);
    // Preserve added year
    g.added=new Date(yr,0,1).getTime();
    if(previousStatus!==g.status)addGameHistory(g,'status',{from:previousStatus,to:g.status},'manual');
    if(previousTitle!==g.title||previousStatus===g.status)addGameHistory(g,'edited',null,'manual');
  } else {
    savedGameId=uid();
    const created={id:savedGameId,...d,playtime:0,sessions:[],lastPlayed:null,added:new Date(yr,0,1).getTime(),history:[]};
    games.unshift(created);addGameHistory(created,'added',null,'manual',created.added);
  }
  const addedDuplicateId=!editingId&&findExistingDuplicateGames(games,savedGameId).length?savedGameId:null;
  const reopenDetailId=editReturnToDetailId===savedGameId?savedGameId:null;
  save();pushToFb();closeModal(Boolean(reopenDetailId));buildFilterBar();renderGrid();updateStats();
  if(reopenDetailId)openDetail(reopenDetailId);
  if(addedDuplicateId)openDuplicateCenter(addedDuplicateId);
}

// ── HOWLONGTOBEAT GAME CARD METADATA ───────────────────────────────────────
// Lookups happen only when a game card is opened (or the user asks again), not
// across the whole library.  The selected result is stored with the game so a
// later cloud sync does not need to query HLTB again.
const HLTB_POSITIVE_CACHE_MS=30*24*60*60*1000;
const HLTB_FAILURE_CACHE_MS=7*24*60*60*1000;
const hltbCandidates=new Map();
const hltbLoadingIds=new Set();
function escapeHltbHtml(value){return String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));}
// Storefronts often append a platform/edition bundle after a spaced dash. If
// that right-hand part explicitly says Switch/PS/Xbox/PC or Edition, discard
// the whole bundle (including its DLC name) and retain the real game title.
function hltbDuration(minutes){return Number(minutes)>0&&Number.isFinite(Number(minutes))?fmtDuration(Number(minutes)*60000):t('No data');}
function hltbPersonalSummary(game,mainStoryMinutes){
  const playedMinutes=Number(game?.playtime||0)/60000;
  if(!Number.isFinite(playedMinutes)||playedMinutes<=0)return '';
  const parts=[`<span><strong>${t('Твій час')}:</strong> ${hltbDuration(playedMinutes)}</span>`];
  const remaining=Number(mainStoryMinutes)-playedMinutes;
  if(Number.isFinite(remaining)&&remaining>0)parts.push(`<span><strong>${t('До Main Story')}:</strong> ~${hltbDuration(remaining)}</span>`);
  return `<div class="hltb-personal">${parts.join('')}</div>`;
}
// One line from the start to 100%: how far the owner's time reaches between
// the HLTB marks. Labels of close marks are pushed apart, the ticks stay put.
function hltbTrack(game,stored){
  const played=(Number(game.playtime)||0)/60000;
  const marks=[['Main Story',stored.mainStoryMinutes],['Main + Extras',stored.mainExtraMinutes],['Completionist',stored.completionistMinutes]].map(([label,value])=>({label,value:Number(value)})).filter(mark=>mark.value>0);
  if(!marks.length)return '';
  const max=Math.max(played,...marks.map(mark=>mark.value)),gap=21,edge=10;
  marks.sort((a,b)=>a.value-b.value).forEach(mark=>{mark.at=mark.value/max*100;mark.label_at=Math.min(100-edge,Math.max(edge,mark.at));});
  for(let i=1;i<marks.length;i++)marks[i].label_at=Math.max(marks[i].label_at,marks[i-1].label_at+gap);
  for(let i=marks.length-1,limit=100-edge;i>=0;i--,limit-=gap)marks[i].label_at=Math.min(marks[i].label_at,limit);
  return `<div class="hltb-track"><b style="width:${(played/max*100).toFixed(1)}%"></b>${marks.map(mark=>`<i style="left:${mark.at.toFixed(1)}%"></i>`).join('')}</div><div class="hltb-marks">${marks.map(mark=>`<span style="--at:${mark.label_at.toFixed(1)}%"${played>=mark.value?' class="passed"':''}>${t(mark.label)}<strong>${hltbDuration(mark.value)}</strong></span>`).join('')}</div>`;
}
function hltbPersist(game){save();pushToFb();renderGrid();if(detailId===game.id)renderHltbPanel(game);}
function hltbApplyMatch(game,candidate,manual=false){
  if(!game||!candidate)return;
  const matchedTitle=/^HLTB game #\d+$/i.test(String(candidate.title||''))?game.title:candidate.title;
  game.hltb={id:candidate.id,title:matchedTitle,year:candidate.year||null,mainStoryMinutes:candidate.mainStoryMinutes||null,mainExtraMinutes:candidate.mainExtraMinutes||null,completionistMinutes:candidate.completionistMinutes||null,allStylesMinutes:candidate.allStylesMinutes||null,sourceUrl:candidate.sourceUrl,checkedAt:Date.now(),fetchedAt:Date.now(),manualMatch:Boolean(manual),hidden:false};
  addGameHistory(game,'hltb',matchedTitle,'HowLongToBeat');
  hltbCandidates.delete(game.id);hltbPersist(game);
}
function hltbShowPicker(game,candidates,query){
  hltbCandidates.set(game.id,{candidates,query});renderHltbPanel(game);
}
function hltbRenderMatchPicker(game,state){
  const rows=state.candidates.map((candidate,index)=>`<button class="hltb-match" data-hltb-action="select" data-hltb-index="${index}" title="${escapeHltbHtml(candidate.title)}"><span><span class="hltb-match-name">${escapeHltbHtml(candidate.title)}</span><span class="hltb-match-meta">${candidate.year||'—'} · ${t('Main Story')}: ${hltbDuration(candidate.mainStoryMinutes)}</span></span><span aria-hidden="true">›</span></button>`).join('');
  const empty=rows?'':`<div class="hltb-message">${t('Встав URL гри HLTB або введи іншу назву, потім натисни «Пошук у HLTB».')}</div>`;
  return `<div class="hltb-heading"><div><div class="hltb-title">${t('Choose the game version in HLTB')}</div><div class="hltb-subtitle">${t('There are several possible matches. Choose the correct version — it will be saved in your library.')}</div></div></div><div class="hltb-search-row"><input class="form-input" id="hltb-search-input" value="${escapeHltbHtml(state.query||game.title)}" maxlength="300" aria-label="${t('Search HLTB')}" placeholder="https://howlongtobeat.com/game/…"><button class="btn btn-ghost btn-sm" data-hltb-action="search">${t('Search HLTB')}</button></div>${empty}<div class="hltb-match-list">${rows}</div>`;
}
function renderHltbPanel(game){
  // Background lookups (the mini-tab) must not draw into another game's card.
  const panel=document.getElementById('d-hltb');if(!panel||!game||detailId!==game.id)return;
  const stored=game.hltb||{};const picker=hltbCandidates.get(game.id);const isLoading=hltbLoadingIds.has(game.id);
  if(picker){panel.innerHTML=hltbRenderMatchPicker(game,picker);bindHltbPanelActions(game);return;}
  if(stored.hidden){
    panel.innerHTML=`<div class="hltb-heading"><div><div class="hltb-title">${t('HLTB completion times')}</div><div class="hltb-subtitle">${t('HLTB data is hidden for this game.')}</div></div></div><div class="hltb-actions"><button class="btn btn-ghost btn-sm" data-hltb-action="show">${t('Show HLTB')}</button><button class="btn btn-ghost btn-sm" data-hltb-action="change">${t('Change match')}</button></div>`;
    bindHltbPanelActions(game);return;
  }
  if(isLoading){
    panel.innerHTML=`<div class="hltb-heading"><div><div class="hltb-title">${t('HLTB completion times')}</div><div class="hltb-subtitle">${t('Looking up HLTB…')}</div></div></div>`;return;
  }
  if(stored.id&&stored.title){
    panel.innerHTML=`<div class="hltb-heading"><div><div class="hltb-title">${t('Прогрес за HowLongToBeat')}</div><div class="hltb-subtitle">${escapeHltbHtml(stored.title)}${stored.year?` · ${stored.year}`:''}${stored.allStylesMinutes?` · ${t('All Styles')}: ${hltbDuration(stored.allStylesMinutes)}`:''}</div></div><button type="button" class="detail-link" data-hltb-action="toggle" aria-controls="hltb-actions" aria-expanded="false">${t('Змінити')}</button></div>${hltbPersonalSummary(game,stored.mainStoryMinutes)}${hltbTrack(game,stored)}<div class="hltb-actions hidden" id="hltb-actions"><button class="btn btn-ghost btn-sm" data-hltb-action="open">${t('Open HLTB')}</button><button class="btn btn-ghost btn-sm" data-hltb-action="change">${t('Change match')}</button><button class="btn btn-ghost btn-sm" data-hltb-action="refresh">${t('Refresh HLTB')}</button><button class="btn btn-ghost btn-sm" data-hltb-action="clear">${t('Clear match')}</button><button class="btn btn-ghost btn-sm" data-hltb-action="hide">${t('Hide HLTB')}</button></div>`;
    bindHltbPanelActions(game);return;
  }
  const unavailable=stored.error==='unavailable';
  panel.innerHTML=`<div class="hltb-heading"><div><div class="hltb-title">${t('HLTB completion times')}</div><div class="hltb-subtitle">${unavailable?t('HLTB is temporarily unavailable. Try again a little later.'):t('HLTB has not been found for this game yet.')}</div></div></div><div class="hltb-actions"><button class="btn btn-ghost btn-sm" data-hltb-action="change">${t('Change match')}</button><button class="btn btn-ghost btn-sm" data-hltb-action="refresh">${t('Refresh HLTB')}</button><button class="btn btn-ghost btn-sm" data-hltb-action="hide">${t('Hide HLTB')}</button></div>`;
  bindHltbPanelActions(game);
}
function bindHltbPanelActions(game){
  const panel=document.getElementById('d-hltb');if(!panel)return;
  panel.querySelectorAll('[data-hltb-action]').forEach(button=>button.onclick=async()=>{
    const action=button.dataset.hltbAction;
    if(action==='open'){if(game.hltb?.sourceUrl)await window.launcher?.openHltbGame?.(game.hltb.sourceUrl);return;}
    if(action==='toggle'){const actions=panel.querySelector('.hltb-actions'),closed=actions.classList.toggle('hidden');button.setAttribute('aria-expanded',String(!closed));return;}
    if(guestBlock())return;
    if(action==='hide'){game.hltb={...(game.hltb||{}),hidden:true};hltbCandidates.delete(game.id);hltbPersist(game);return;}
    if(action==='show'){game.hltb={...(game.hltb||{}),hidden:false};hltbPersist(game);return;}
    if(action==='clear'){delete game.hltb;hltbCandidates.delete(game.id);hltbPersist(game);return;}
    if(action==='refresh'){await lookupHltb(game.id,game.title,false);return;}
    if(action==='change'){hltbShowPicker(game,[],game.title);return;}
    if(action==='search'){const query=panel.querySelector('#hltb-search-input')?.value?.trim();await lookupHltb(game.id,query,true);return;}
    if(action==='select'){const picker=hltbCandidates.get(game.id);const candidate=picker?.candidates?.[Number(button.dataset.hltbIndex)];if(candidate)hltbApplyMatch(game,candidate,true);}
  });
}
async function lookupHltb(id,query,alwaysPick){
  const game=getGame(id);const requestedQuery=String(query||'').trim();const directLink=hltbLinkInfo(requestedQuery);const cleanQuery=hltbSearchTitle(requestedQuery);if(!game||!cleanQuery||hltbLoadingIds.has(id))return;
  if(!window.launcher?.searchHltb&&!directLink?.id){game.hltb={...(game.hltb||{}),error:'unavailable',checkedAt:Date.now()};hltbPersist(game);return;}
  hltbCandidates.delete(id);hltbLoadingIds.add(id);renderHltbPanel(game);
  try{
    if(directLink?.id&&window.launcher?.fetchHltbGame){const detail=await window.launcher.fetchHltbGame(requestedQuery);if(detail?.ok&&detail.result){hltbApplyMatch(game,detail.result,true);return;}}
    const response=window.launcher?.searchHltb?await window.launcher.searchHltb(cleanQuery):{ok:false,error:'NO_RESULTS',results:[]};
    const candidates=Array.isArray(response?.results)?rankHltbCandidates(game,response.results):[];
    if(!response?.ok||!candidates.length){game.hltb={...(game.hltb||{}),error:response?.error==='NO_RESULTS'?'not-found':'unavailable',checkedAt:Date.now(),hidden:false};hltbPersist(game);return;}
    if(directLink?.id){const linked=candidates.find(candidate=>Number(candidate.id)===directLink.id);if(linked){hltbApplyMatch(game,linked,true);return;}}
    const exact=candidates.filter(candidate=>hltbTitleKey(candidate.title)===hltbTitleKey(game.title));
    if(exact.length===1&&!alwaysPick)hltbApplyMatch(game,exact[0]);
    else hltbShowPicker(game,candidates,cleanQuery);
  }catch{game.hltb={...(game.hltb||{}),error:'unavailable',checkedAt:Date.now(),hidden:false};hltbPersist(game);}
  finally{hltbLoadingIds.delete(id);if(detailId===id)renderHltbPanel(game);}
}
function maybeLookupHltb(game){
  const stored=game.hltb||{};const age=Date.now()-Number(stored.checkedAt||0);
  if(isGuest||stored.hidden||hltbLoadingIds.has(game.id)||hltbCandidates.has(game.id)||stored.id&&age<HLTB_POSITIVE_CACHE_MS||stored.error&&age<HLTB_FAILURE_CACHE_MS)return null;
  return lookupHltb(game.id,game.title,false);
}

// ── GAME HISTORY ───────────────────────────────────────────────────────────
// Newer records append explicit events. Older libraries are supported too:
// their existing `added`, source IDs and sessions are projected into the same
// timeline without rewriting the underlying data.
function addGameHistory(game,kind,detail=null,source=null,at=Date.now()){
  if(!game)return;
  if(!Array.isArray(game.history))game.history=[];
  game.history.push({id:uid(),kind,detail,source,at:Number(at)||Date.now()});
  if(game.history.length>200)game.history.splice(0,game.history.length-200);
}
function historySourceLabel(source){if(source==='nintendo-sync'||source==='Nintendo Sync')return 'Nintendo Sync';if(source==='3ds')return '3DS Sync';if(source==='steam'||source==='Steam Import')return 'Steam';if(source==='manual')return currentLanguage==='en'?'Manual':'Вручну';return source||'';}
function gameHistoryEvents(game){
  const events=Array.isArray(game.history)?[...game.history]:[];
  if(!events.some(event=>event.kind==='added')&&game.added)events.push({kind:'added',at:game.added});
  if(game.steamAppId&&!events.some(event=>event.kind==='import'&&/steam/i.test(String(event.source||''))))events.push({kind:'import',source:'Steam Import',at:game.added||Date.now()});
  if(game.nintendoTitleId&&!events.some(event=>event.kind==='import'&&/nintendo/i.test(String(event.source||''))))events.push({kind:'import',source:'Nintendo Sync',at:game.added||Date.now()});
  (game.sessions||[]).forEach(session=>events.push({kind:'session',source:session.source,at:session.start||session.end||Date.now(),detail:{duration:session.dur||0}}));
  return events.filter(event=>Number(event.at)>0).sort((a,b)=>Number(b.at)-Number(a.at));
}
function historyEventText(event){
  if(event.kind==='added')return t('Game added to library');
  if(event.kind==='import')return `${t('Imported from')} ${historySourceLabel(event.source)}`;
  if(event.kind==='status')return `${t('Status changed')}: ${t(event.detail?.from||'')} → ${t(event.detail?.to||'')}`;
  if(event.kind==='edited')return t('Game edited');
  if(event.kind==='hltb')return t('HLTB match linked');
  if(event.kind==='session'){const duration=event.detail?.duration;return `${t('Play session')}${event.source?` · ${historySourceLabel(event.source)}`:''}${duration?` · ${fmtTime(duration)}`:''}`;}
  if(event.kind==='session-delete')return `${t('Сесію видалено')}${event.detail?.duration?` · ${fmtTime(event.detail.duration)}`:''}`;
  if(event.kind==='session-edit')return `${t('Сесію відредаговано')}${event.detail?.from&&event.detail?.to?` · ${fmtTime(event.detail.from)} → ${fmtTime(event.detail.to)}`:''}`;
  if(event.kind==='playtime-edit')return `${t('Час гри змінено')}${event.detail?.from!=null&&event.detail?.to!=null?` · ${fmtTime(event.detail.from)} → ${fmtTime(event.detail.to)}`:''}`;
  if(event.kind==='merge')return `${t('Об’єднано з')} ${event.detail?.title||t('іншою карткою')}`;
  return String(event.detail||'');
}
function renderGameHistory(game){
  const list=document.getElementById('d-history');if(!list||!game||list.classList.contains('hidden'))return;
  const events=gameHistoryEvents(game);
  historyUi.renderGameHistory(events,{list,emptyText:t('No history events yet'),formatEvent:event=>historyEventText(event),formatDate:fmtDateTime});
}
// The review editor and the full history open in place, inside their cards.
function setDetailHistory(open){
  document.getElementById('d-history').classList.toggle('hidden',!open);document.getElementById('d-log').classList.toggle('hidden',open);
  const button=document.getElementById('d-history-toggle');button.textContent=t(open?'Показати менше':'Уся історія');button.setAttribute('aria-expanded',String(open));
  if(open)renderGameHistory(getGame(detailId));
}
function setReviewEditing(open){
  document.getElementById('d-review-pane').classList.toggle('hidden',!open);
  const button=document.getElementById('d-review-edit');button.textContent=t(open?'Показати менше':'Редагувати');button.setAttribute('aria-expanded',String(open));
  if(open)document.getElementById('d-review-input').focus();
}
// Text typed but not saved yet survives a redraw of the same open game.
const detailSaved={notes:'',review:'',reviewPublic:false};
const notesDirty=()=>document.getElementById('d-notes-input').value!==detailSaved.notes;
const reviewDirty=()=>document.getElementById('d-review-input').value!==detailSaved.review||document.getElementById('d-review-public').checked!==detailSaved.reviewPublic;
const isDetailOpen=()=>!document.getElementById('detail-modal').classList.contains('hidden');
function renderDetailPlay(game){
  const button=document.getElementById('d-play'),isActive=activeGameId===game.id;
  const label=isActive?'Пауза':game.steamAppId||game.localExecutable?'Грати':'Таймер';
  button.classList.toggle('is-active',isActive);button.replaceChildren(t(label));
  button.setAttribute('aria-label',t(label==='Таймер'?'Запустити таймер':label)+': '+game.title);
  if(isActive){const timer=document.createElement('span');timer.id='d-play-timer';timer.textContent=fmtTime(Date.now()-timerBase());button.append(timer);}
}
function renderDetailRating(game){const box=document.getElementById('d-rating');box.textContent=game.rating?`★ ${game.rating}`:'';box.hidden=!game.rating;}
function detailStatsOptions(){return{activeGameId,activeStart:timerBase(),fmtDuration,fmtTime,fmtDate,fmtDateTime,translate:t};}
// A session that starts or ends updates the open window without a full redraw.
function refreshOpenDetail(){
  const game=isDetailOpen()&&getGame(detailId);if(!game)return;
  renderDetailPlay(game);detailUi.renderGameStats(game,detailStatsOptions());renderGameHistory(game);
  if(!hltbCandidates.has(game.id))renderHltbPanel(game);
}
function renderReviewEditor(game){
  const input=document.getElementById('d-review-input');
  input.value=String(game.review?.markdown||'');
  document.getElementById('d-review-public').checked=Boolean(game.review?.public&&input.value.trim());
  detailSaved.review=input.value;detailSaved.reviewPublic=document.getElementById('d-review-public').checked;
  document.getElementById('d-review-state').textContent='';
  document.getElementById('d-review-preview').innerHTML=PRGReviewMarkdown.render(input.value);
}

// DETAIL
function sourceDisplayName(source){const names={steam:'Steam',nintendo:'Nintendo',backloggd:'Backloggd',gog:'GOG',epic:'Epic Games',ubisoft:'Ubisoft Connect',ea:'EA app','battle.net':'Battle.net',playstation:'PlayStation',xbox:'Xbox'};return names[String(source?.type||'').toLowerCase()]||source?.type||'Platform';}
function renderGameSources(game){const box=document.getElementById('d-sources');if(!box)return;box.replaceChildren();const sources=typeof ensureGameSources==='function'?ensureGameSources(game):Array.isArray(game.sources)?game.sources:[];if(!sources.length){const empty=document.createElement('span');empty.className='source-chip';empty.textContent=t('Не підключено');box.appendChild(empty);return;}sources.forEach(source=>{const chip=document.createElement('span');chip.className='source-chip';const name=document.createElement('span');name.textContent=sourceDisplayName(source);chip.appendChild(name);if(source.id){const id=document.createElement('span');id.className='source-chip-id';id.textContent=String(source.id);chip.appendChild(id);}box.appendChild(chip);});}
function openDetail(id){
  const same=detailId===id&&isDetailOpen(),keepNotes=same&&notesDirty(),keepReview=same&&reviewDirty();
  detailId=id;const game=getGame(id);if(!game)return;
  if(!same){setDetailHistory(false);setReviewEditing(false);}
  renderCompanions(game);
  detailUi.renderGameDetail(game,{...detailStatsOptions(),createStatusButton,renderGameSources,setRatingUI,renderHltbPanel,renderGameHistory,bannerImage:artFor(game)?.hero||game.cover,keepNotes});
  if(!keepNotes)detailSaved.notes=document.getElementById('d-notes-input').value;
  renderDetailPlay(game);renderDetailRating(game);
  applyDetailAccent(game);
  if(!keepReview)renderReviewEditor(game);
  renderStatusHint(game);
  detailFocus.open(document.getElementById('detail-modal'));
  if(!same)document.querySelector('#detail-modal .detail-body').scrollTop=0;
  maybeLookupHltb(game);
}
// Status suggestions never change a game on their own: the owner accepts one
// or dismisses it, and a dismissed one stays hidden (see progress-utils.js).
function statusHintText(hint){
  const en=currentLanguage==='en';
  if(hint.kind==='done')return en?`Played ${hint.percent}% of the HLTB Main Story. Completed?`:`Награно ${hint.percent}% від HLTB Main Story. Пройдено?`;
  return en?`Not played for ${hint.days} days. Move back to the backlog?`:`Не запускав ${hint.days} дн. Повернути в беклог?`;
}
function renderStatusHint(game){
  const box=document.getElementById('d-status-hint');if(!box)return;
  const hint=isGuest?null:progressUtils.suggestStatus(game,{activeGameId});
  box.replaceChildren();box.classList.toggle('hidden',!hint);if(!hint)return;
  box.dataset.kind=hint.kind;
  const text=document.createElement('span');text.className='status-hint-text';text.textContent=statusHintText(hint);
  const accept=document.createElement('button');accept.type='button';accept.className='btn btn-ghost btn-sm';accept.textContent=t(hint.to);
  accept.onclick=()=>{setGameStatus(game.id,hint.to);};
  const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='status-hint-dismiss';dismiss.textContent='✕';dismiss.title=t('Сховати підказку');dismiss.setAttribute('aria-label',t('Сховати підказку'));
  dismiss.onclick=()=>{game.statusHints=progressUtils.dismissHint(game,hint.kind);save();pushToFb().catch(error=>console.warn('[Sync] Status hint failed',error));renderStatusHint(game);renderGrid();};
  box.append(text,accept,dismiss);
}
// The game page takes its accent from the game's art (accent-color.js).
async function applyDetailAccent(game){
  const modal=document.getElementById('detail-modal');if(!modal)return;
  modal.style.removeProperty('--game-accent');
  const color=await gameAccent(game);
  if(color&&detailId===game.id)modal.style.setProperty('--game-accent',color);
}
function closeDetail(restoreFocus=true){detailFocus.close(document.getElementById('detail-modal'),restoreFocus);}

// TIME EDITOR
function openTimeEditor(id){
  timeEditId=id;const game=getGame(id);if(!game)return;
  document.getElementById('time-modal-title').textContent=t('Edit time')+' — '+game.title;
  const ms=game.playtime||0;
  const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=s%60;
  document.getElementById('te-hours').value=h;
  document.getElementById('te-min').value=m;
  document.getElementById('te-sec').value=sec;
  renderTimeEditorSessions(game);
  // Set default date for add session
  document.getElementById('as-date').value=new Date().toISOString().slice(0,10);
  document.getElementById('as-h').value='';
  document.getElementById('as-m').value='';
  document.getElementById('time-modal').classList.remove('hidden');
  document.getElementById('te-hours').focus({preventScroll:true});
}

function renderTimeEditorSessions(game){
  const sessions=game.sessions||[];
  document.getElementById('te-sess-count').textContent=sessionCountText(sessions.length);
  const list=document.getElementById('te-sessions-list');
  if(!sessions.length){list.innerHTML=`<div style="color:var(--text3);font-size:13px;padding:8px 0">${t('No sessions')}</div>`;return;}
  list.innerHTML=[...sessions].reverse().map((s,revIdx)=>{
    const realIdx=sessions.length-1-revIdx;
    return `<div class="session-edit-row">
      <span class="session-edit-date">${fmtDate(s.start)}</span>
      <span class="session-edit-dur">${fmtTime(s.dur)}</span>
      <button class="session-edit-btn" data-session-edit="${realIdx}">${t('Edit')}</button>
      <button class="session-del-btn" title="${t('Видалити сесію')}" aria-label="${t('Видалити сесію')}" data-tooltip="${t('Видалити сесію')}" data-session-delete="${realIdx}">✕</button>
    </div>`;
  }).join('');
  // Delegated so the rows need no inline handlers (the page CSP forbids them).
  list.onclick=event=>{const edit=event.target.closest('[data-session-edit]');if(edit){editSessionDur(Number(edit.dataset.sessionEdit));return;}const remove=event.target.closest('[data-session-delete]');if(remove)deleteSession(Number(remove.dataset.sessionDelete));};
}

window.deleteSession = function(idx){
  const game=getGame(timeEditId);if(!game)return;
  const removed=game.sessions[idx];
  game.sessions.splice(idx,1);
  addGameHistory(game,'session-delete',{duration:removed?.dur||0},'manual');
  renderTimeEditorSessions(game);
};

window.editSessionDur = function(idx){
  const game=getGame(timeEditId);if(!game)return;
  const s=game.sessions[idx];
  const cur=fmtTime(s.dur);
  const newVal=prompt(`Edit session duration (HH:MM:SS)\nCurrent: ${cur}`,'');
  if(!newVal)return;
  const parts=newVal.split(':').map(Number);
  if(parts.length!==3||parts.some(isNaN)){alert('Invalid format. Use HH:MM:SS');return;}
  const newMs=(parts[0]*3600+parts[1]*60+parts[2])*1000;
  if(newMs<=0)return;
  const previousMs=game.sessions[idx].dur||0;
  game.sessions[idx].dur=newMs;
  game.sessions[idx].end=game.sessions[idx].start+newMs;
  addGameHistory(game,'session-edit',{from:previousMs,to:newMs},'manual');
  renderTimeEditorSessions(game);
};

function saveTimeEditor(){
  const game=getGame(timeEditId);if(!game)return;
  const h=parseInt(document.getElementById('te-hours').value)||0;
  const m=parseInt(document.getElementById('te-min').value)||0;
  const s=parseInt(document.getElementById('te-sec').value)||0;
  const newMs=(h*3600+m*60+s)*1000;
  const previousMs=Number(game.playtime||0);
  game.playtime=newMs;
  if(previousMs!==newMs)addGameHistory(game,'playtime-edit',{from:previousMs,to:newMs},'manual');
  // recalc lastPlayed from sessions
  const sessions=game.sessions||[];
  if(sessions.length) game.lastPlayed=Math.max(...sessions.map(s=>s.end));
  // Move to top after manual session edit
  const _tei=games.findIndex(g=>g.id===timeEditId);if(_tei>0){const[_tg]=games.splice(_tei,1);games.unshift(_tg);}
  save();pushToFb();
  document.getElementById('time-modal').classList.add('hidden');
  openDetail(timeEditId);
  renderGrid();updateStats();
}

document.getElementById('as-add').onclick=()=>{
  const game=getGame(timeEditId);if(!game)return;
  const dateVal=document.getElementById('as-date').value;
  const h=parseInt(document.getElementById('as-h').value)||0;
  const m=parseInt(document.getElementById('as-m').value)||0;
  if(!dateVal||(h===0&&m===0)){alert('Enter date and duration');return;}
  const start=new Date(dateVal).getTime();
  const dur=(h*3600+m*60)*1000;
  if(!game.sessions)game.sessions=[];
  game.sessions.push({start,end:start+dur,dur,source:'manual'});
  game.sessions.sort((a,b)=>a.start-b.start);
  renderTimeEditorSessions(game);
};

// STATS PAGE
async function shareRecapPicture(button,year){
  const recap=makeStatsDashboard().yearly?.[year];if(!recap||button.disabled)return;
  button.disabled=true;
  try{await window.PRGRecapImage.share(window.PRGRecapImage.fromYear(recap,{hours:fmtHours,title:t('Твій рік у іграх'),footer:'PRGLauncher',labels:{gameOfYear:t('Гра року'),played:t('награно'),sessions:t('Сесій').toLocaleLowerCase(),days:t('активних днів'),games:t('ігор зіграно')}}));}
  catch(error){console.error('[Recap] Could not draw the picture',error);alert(t('Не вдалося створити картинку рекапу.'));}
  finally{button.disabled=false;}
}
function renderStatsOverview(){
  const root=document.getElementById('year-recap');if(!root)return;
  const currentYear=new Date().getFullYear();const years=[...new Set(games.flatMap(game=>(game.sessions||[]).map(session=>new Date(session.start).getFullYear())).filter(year=>Number.isFinite(year)&&year>1970))].sort((a,b)=>b-a);if(!years.includes(currentYear))years.unshift(currentYear);
  const savedYear=Number(localStorage.getItem('gv-recap-year-v1'));const year=years.includes(savedYear)?savedYear:years[0];const stats=yearStats.buildYearStats(games,year);const {sessions,yearGames,yearMs,activeDays,months,monthSessions,longest,recurring}=stats;const top=yearGames[0];const maxMonth=Math.max(1,...months),monthNames=currentLanguage==='en'?['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']:['Січ','Лют','Бер','Кві','Тра','Чер','Лип','Сер','Вер','Жов','Лис','Гру'];const maxMonthIndex=months.indexOf(Math.max(...months));const esc=value=>escapeHltbHtml(value??'');const fmtDate=ts=>ts?new Date(ts).toLocaleDateString(currentLanguage==='en'?'en-US':'uk-UA',{day:'2-digit',month:'short'}):'—';
  if(!sessions.length){
    root.replaceChildren();
    const heading=document.createElement('div');heading.className='stats-empty-heading';
    const title=document.createElement('h2');title.textContent=t('Твій рік у іграх');heading.appendChild(title);
    const select=document.createElement('select');select.className='filter-select';select.setAttribute('aria-label',t('Рік recap'));
    years.forEach(item=>{const option=document.createElement('option');option.value=String(item);option.textContent=String(item);option.selected=item===year;select.appendChild(option);});
    select.addEventListener('change',event=>{localStorage.setItem('gv-recap-year-v1',event.target.value);renderStatsPage();document.getElementById('stats-year-select')?.focus({preventScroll:true});});select.id='stats-year-select';heading.appendChild(select);root.appendChild(heading);
    const body=document.createElement('div');root.appendChild(body);
    renderActionState(body,{title:games.length?'За цей рік сесій ще немає':'Статистика з’явиться після першої гри',detail:games.length?'Обери інший рік або запусти гру з бібліотеки, щоб записати сесію.':'Додай гру та запусти таймер — тут з’являться час, сесії й підсумки року.',actions:[{label:games.length?'До бібліотеки':'Додати гру',onClick:games.length?()=>setMainPage('library'):openAddSourceModal,primary:true}]});
    return stats;
  }
  const platformMs=new Map();yearGames.forEach(({game,ms})=>{const platform=game.platform||'Other';platformMs.set(platform,(platformMs.get(platform)||0)+ms);});const topRows=yearGames.slice(0,5).map(({game,ms},index)=>`<button type="button" class="stats-rank stats-clickable" data-stats-game="${esc(game.id)}" aria-label="${esc(game.title)} · ${fmtHours(ms)}"><b style="color:${index?'var(--accent2)':'var(--green)'}">${index+1}</b><div class="stats-thumb">${game.cover?`<img src="${esc(game.cover)}" alt="">`:''}</div><div><div class="stats-name">${esc(game.title)}</div><div class="stats-track"><div class="stats-fill" style="width:${Math.max(5,Math.round(ms/(top?.ms||1)*100))}%"></div></div></div><span class="stats-time">${fmtHours(ms)}</span></button>`).join('')||`<div class="stats-muted">${t('Ще немає сесій')}</div>`;
  const monthRows=months.map((ms,index)=>`<button class="stats-month ${sessions.length&&index===maxMonthIndex?'active peak':''}" data-stats-month="${index}" type="button" title="${monthNames[index]}: ${fmtHours(ms)}" aria-label="${monthNames[index]}: ${fmtHours(ms)}" aria-pressed="${Boolean(sessions.length&&index===maxMonthIndex)}"><div class="stats-month-bar" style="height:${Math.max(3,Math.round(ms/maxMonth*134))}px"></div><div class="stats-month-label">${monthNames[index]}</div></button>`).join('');const platformRows=[...platformMs.entries()].sort((a,b)=>b[1]-a[1]).map(([platform,ms])=>`<div class="stats-platform"><button type="button" data-stats-platform="${esc(platform)}">${esc(platform)}</button><div class="stats-track"><div class="stats-fill" style="width:${Math.max(5,Math.round(ms/(yearMs||1)*100))}%"></div></div><span class="stats-time">${fmtHours(ms)}</span></div>`).join('')||`<div class="stats-muted">—</div>`;const recent=[...sessions].sort((a,b)=>(b.end||b.start)-(a.end||a.start)).slice(0,5);const gameCards=yearGames.map(({game,ms})=>`<button type="button" class="stats-game stats-clickable" data-stats-game="${esc(game.id)}" aria-label="${esc(game.title)} · ${fmtHours(ms)}">${game.cover?`<img src="${esc(game.cover)}" alt="" loading="lazy">`:'<div class="stats-game-cover"></div>'}<p>${esc(game.title)}<br><span class="stats-muted">${fmtHours(ms)} · ${(game.sessions||[]).filter(session=>new Date(session.start).getFullYear()===year).length} ${t('сесій')}</span></p></button>`).join('');
  const formatMonthDetail=index=>{const totals=new Map();sessions.forEach(session=>{if(new Date(session.start).getMonth()!==index)return;const game=session.game;totals.set(game.id,{game,ms:(totals.get(game.id)?.ms||0)+Math.max(0,Number(session.dur)||0)});});const topMonth=[...totals.values()].sort((a,b)=>b.ms-a.ms)[0];return `${monthNames[index]}: ${fmtHours(months[index])} · ${monthSessions[index]} ${t('сесій').toLowerCase()}${topMonth?` · ${t('Найбільше часу пішло на')} ${topMonth.game.title}`:''}`;};
  root.innerHTML=`<div class="stats-new"><section class="stats-hero"><div class="stats-head"><div><div class="year-recap-sub">PRG RECAP · ${year}</div><div class="stats-title">${t('Твій рік у іграх')}</div><div class="stats-copy">${top?`${t('Найбільше часу пішло на')} ${esc(top.game.title)}.`:t('Додай першу сесію, щоб побачити історію.')}</div></div><select class="filter-select" id="stats-year-select" aria-label="${t('Рік recap')}">${years.map(item=>`<option value="${item}" ${item===year?'selected':''}>${item}</option>`).join('')}</select></div><div class="stats-metrics"><div class="stats-metric"><small>${t('Награно')}</small><strong>${fmtHours(yearMs)}</strong></div><div class="stats-metric"><small>${t('Сесій')}</small><strong>${sessions.length}</strong></div><div class="stats-metric"><small>${t('Активних днів')}</small><strong>${activeDays.size}</strong></div><div class="stats-metric"><small>${t('Середня сесія')}</small><strong>${fmtHours(yearMs/sessions.length)}</strong></div><div class="stats-metric"><small>${t('Ігор зіграно')}</small><strong>${yearGames.length}</strong></div></div></section><div class="stats-grid"><section class="stats-panel"><h3>${t('Гра року')}</h3>${top?`<div class="stats-feature stats-clickable" role="button" tabindex="0" data-stats-game="${esc(top.game.id)}" aria-label="${t('Гра року')}: ${esc(top.game.title)}">${top.game.cover?`<img src="${esc(top.game.cover)}" alt="">`:'<div class="stats-feature img"></div>'}<div><div class="stats-feature-name">${esc(top.game.title)}</div><div class="stats-feature-time">${fmtHours(top.ms)} · ${(top.game.sessions||[]).filter(session=>new Date(session.start).getFullYear()===year).length} ${t('сесій')}</div><div class="stats-muted">${esc(top.game.platform||'—')}</div></div></div>`:`<div class="stats-muted">${t('Ще немає сесій')}</div>`}</section><section class="stats-panel"><h3>${t('Топ ігор за часом')}</h3>${topRows}</section></div><section class="stats-panel stats-month-panel"><div class="stats-section-heading"><h3>${t('Активність по місяцях')}</h3><span class="stats-peak">${t('Найактивніший місяць')}: ${monthNames[maxMonthIndex]}</span></div><div class="stats-months">${monthRows}</div><div class="stats-month-detail" id="stats-month-detail">${esc(formatMonthDetail(maxMonthIndex))}</div></section><div class="stats-grid stats-details-grid"><section class="stats-panel"><h3>${t('Час за платформами')}</h3>${platformRows}</section><section class="stats-panel"><h3>${t('Останні сесії')}</h3>${recent.length?recent.map(session=>`<div class="stats-session"><b>${esc(session.game.title)}</b><span>${fmtDate(session.start)}</span><span>${fmtHours(session.dur)}</span></div>`).join(''):`<div class="stats-muted">${t('Ще немає сесій')}</div>`}</section></div><section class="stats-panel"><h3>${t('Ігри цього року')}</h3><div class="stats-games">${gameCards||`<div class="stats-muted">${t('Ще немає сесій')}</div>`}</div></section></div>`;
  document.getElementById('stats-year-select')?.addEventListener('change',event=>{localStorage.setItem('gv-recap-year-v1',event.target.value);renderStatsPage();document.getElementById('stats-year-select')?.focus({preventScroll:true});});
  root.querySelectorAll('[data-stats-game]').forEach(node=>{const open=()=>{if(node.dataset.statsGame)openDetail(node.dataset.statsGame);};node.addEventListener('click',open);if(node.matches('[role="button"]'))node.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}});});
  root.querySelectorAll('[data-stats-month]').forEach(node=>node.addEventListener('click',()=>{const index=Number(node.dataset.statsMonth);root.querySelectorAll('[data-stats-month]').forEach(item=>{const active=Number(item.dataset.statsMonth)===index;item.classList.toggle('active',active);item.setAttribute('aria-pressed',String(active));});const detail=document.getElementById('stats-month-detail');if(detail)detail.textContent=formatMonthDetail(index);}));
  root.querySelectorAll('[data-stats-platform]').forEach(node=>node.addEventListener('click',()=>{const platform=node.dataset.statsPlatform;feedbackUi.announce(`${platform}: ${fmtHours(platformMs.get(platform)||0)}`);}));
  return stats;
}
function addMostReturnedStatsCard(stats){
  const panel=document.querySelector('.stats-new>.stats-grid:first-of-type .stats-panel:first-child');
  if(!panel||panel.querySelector('.stats-returned-card'))return;
  const recurring=stats.recurring;
  const longest=stats.longest;
  if(!recurring&&!longest)return;
  const card=(title,game,detail)=>{
    if(!game)return '';
    const cover=game.cover?`<img src="${escapeHltbHtml(game.cover)}" alt="">`:'<div class="stats-returned-cover"></div>';
    return `<div class="stats-returned-card"><h3>${title}</h3><div class="stats-returned-inner stats-clickable" role="button" tabindex="0" data-stats-game="${escapeHltbHtml(game.id)}" aria-label="${title}: ${escapeHltbHtml(game.title)}">${cover}<div><b>${escapeHltbHtml(game.title)}</b><div class="stats-feature-time">${detail}</div></div></div></div>`;
  };
  panel.insertAdjacentHTML('beforeend',card(t('Найчастіше повертався'),recurring?.game,`${recurring?.count||0} ${t('сесій')} · ${fmtHours(recurring?.ms||0)}`)+card(t('Найдовша сесія'),longest?.game,`${longest?fmtHours(longest.dur):'—'} ${t('без перерви')}`));
  panel.querySelectorAll('.stats-returned-inner').forEach(node=>{const open=()=>openDetail(node.dataset.statsGame);node.addEventListener('click',event=>{event.stopPropagation();open();});node.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();open();}});});
}
// Pace against HLTB and when the backlog would be done at the recent rate.
// It describes the library now, so it does not follow the year picker.
function backlogForecastText(weeks){
  const en=currentLanguage==='en';
  if(weeks<8){const n=Math.max(1,Math.round(weeks));return en?`~${n} wk`:`~${n} тиж.`;}
  const months=weeks/4.345;
  if(months<24){const n=Math.round(months);return en?`~${n} mo`:`~${n} міс.`;}
  const years=Math.round(months/12*10)/10;return en?`~${years} yr`:`~${years} р.`;
}
function addPaceStatsPanel(){
  const root=document.querySelector('.stats-new');if(!root||root.querySelector('.stats-pace-panel'))return;
  const pace=progressUtils.buildPace(games,{now:Date.now()});
  if(!pace.withHltb&&!pace.samples)return;
  const en=currentLanguage==='en';
  const panel=document.createElement('section');panel.className='stats-panel stats-pace-panel';
  const heading=document.createElement('h3');heading.textContent=t('Темп і беклог');panel.appendChild(heading);
  const metrics=document.createElement('div');metrics.className='stats-pace-metrics';
  const metric=(label,value,detail)=>{const box=document.createElement('div');box.className='stats-metric';const small=document.createElement('small');small.textContent=label;const strong=document.createElement('strong');strong.textContent=value;const note=document.createElement('span');note.className='stats-muted';note.textContent=detail;box.append(small,strong,note);metrics.appendChild(box);};
  const percent=Math.round(Math.abs(1-pace.pace)*100);
  const paceDetail=!pace.measured
    ?(en?`Needs 3 completed games with HLTB data (now ${pace.samples}), HLTB is used as is`:`Потрібно 3 пройдені гри з даними HLTB (зараз ${pace.samples}), поки рахую за HLTB`)
    :percent<5?(en?`Right on HLTB Main Story · ${gameCountText(pace.samples)}`:`Точно як HLTB Main Story · ${gameCountText(pace.samples)}`)
    :pace.pace<1?(en?`${percent}% faster than HLTB Main Story · ${gameCountText(pace.samples)}`:`На ${percent}% швидше за HLTB Main Story · ${gameCountText(pace.samples)}`)
    :(en?`${percent}% slower than HLTB Main Story · ${gameCountText(pace.samples)}`:`На ${percent}% повільніше за HLTB Main Story · ${gameCountText(pace.samples)}`);
  metric(t('Твій темп'),pace.measured?`${pace.pace.toFixed(2)}× HLTB`:'1.00× HLTB',paceDetail);
  metric(t('Залишилось у беклозі'),`~${fmtHours(pace.remainingMs)}`,en?`${gameCountText(pace.withHltb)} with HLTB data${pace.missing?` · ${pace.missing} without`:''}`:`${gameCountText(pace.withHltb)} з даними HLTB${pace.missing?` · ${pace.missing} без даних`:''}`);
  metric(t('Прогноз беклогу'),pace.weeks==null?'—':backlogForecastText(pace.weeks),pace.weeks==null?(pace.remainingMs?(en?'No play in the last 90 days yet':'За останні 90 днів ще не грав'):(en?'Nothing left to play':'Беклог розібрано')):(en?`at your ${fmtHours(pace.weeklyMs)} a week over the last 90 days`:`при твоїх ${fmtHours(pace.weeklyMs)} на тиждень за останні 90 днів`));
  panel.appendChild(metrics);
  const listTitle=document.createElement('h3');listTitle.textContent=t('Найближче до фінішу');panel.appendChild(listTitle);
  if(!pace.closest.length){const empty=document.createElement('div');empty.className='stats-muted';empty.textContent=t('Немає ігор «Граю» з даними HLTB');panel.appendChild(empty);}
  pace.closest.forEach(({game,leftMs})=>{const row=document.createElement('button');row.type='button';row.className='stats-session stats-clickable';const name=document.createElement('b');name.textContent=game.title;const left=document.createElement('span');left.textContent=en?`~${fmtHours(leftMs)} left`:`~${fmtHours(leftMs)} до кінця`;row.append(name,left);row.addEventListener('click',()=>openDetail(game.id));panel.appendChild(row);});
  const anchor=root.querySelector('.stats-month-panel');root.insertBefore(panel,anchor||null);
}
function renderStatsPage(){
  const finishPerf=perfMetrics.start('statsRender');
  const stats=renderStatsOverview();
  const yearSelect=document.getElementById('stats-year-select');
  if(stats?.sessions?.length&&yearSelect){const picture=document.createElement('button');picture.type='button';picture.className='btn btn-ghost btn-sm';picture.id='stats-picture-btn';picture.textContent=t('Картинка рекапу');picture.onclick=()=>shareRecapPicture(picture,yearSelect.value);yearSelect.after(picture);}
  if(stats)addMostReturnedStatsCard(stats);
  if(stats)addPaceStatsPanel();
  finishPerf(stats?1:0);
}

// REFETCH TAGS
async function refetchAllTags(){
  const total=games.length;
  const progressEl=document.getElementById('refetch-progress');
  const logEl=document.getElementById('refetch-log');
  const statusEl=document.getElementById('refetch-status');
  const counterEl=document.getElementById('refetch-counter');
  const barEl=document.getElementById('refetch-bar');
  const startBtn=document.getElementById('refetch-start');
  const appendLog=(message,color)=>{const line=document.createElement('div');line.style.color=`var(${color})`;line.textContent=message;logEl.appendChild(line);};
  progressEl.style.display='block';
  logEl.style.display='block';
  logEl.innerHTML='';
  startBtn.disabled=true;
  startBtn.textContent=t('Оновлюємо…');
  let updated=0,failed=0;
  for(let i=0;i<games.length;i++){
    const game=games[i];
    counterEl.textContent=`${i+1} / ${total}`;
    statusEl.textContent=game.title;
    barEl.style.width=`${Math.round((i+1)/total*100)}%`;
    try{
      const d=await requestRawg(game.title,1);
      const g=d.results?.[0];
      if(g){
        game.genres=(g.genres||[]).map(x=>x.name);
        game.tags=(g.tags||[]).slice(0,10).map(x=>x.name);
        updated++;
        appendLog(`✓ ${game.title}`,'--green');
      } else {
        failed++;
        appendLog(`— ${game.title} (${t('Не знайдено')})`,'--text3');
      }
    } catch(e){
      failed++;
      appendLog(`✕ ${game.title}`,'--coral');
    }
    logEl.scrollTop=logEl.scrollHeight;
    // Small delay to avoid rate limiting
    await new Promise(r=>setTimeout(r,300));
  }
  save();pushToFb();renderGrid();
  statusEl.textContent=`${t('Оновлено')}: ${updated} · ${t('Не знайдено')}: ${failed}`;
  startBtn.disabled=false;
  startBtn.textContent=`${t('Готово')} ✓`;
  startBtn.style.background='rgba(52,211,153,.2)';
  startBtn.style.color='var(--green)';
}

// GUEST GUARD
let isGuest = false;
function guestBlock() {
  if(!isGuest) return false;
  const msg = document.createElement('div');
  msg.textContent = '🔒 Тільки для власника';
  msg.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:var(--bg3);color:var(--text2);border:1px solid var(--border2);padding:10px 20px;border-radius:8px;font-size:13px;z-index:9999;pointer-events:none;animation:fadeIn .2s ease';
  document.body.appendChild(msg);
  setTimeout(()=>msg.remove(), 2000);
  return true;
}

// EVENTS
function openAddSourceModal(){
  if(guestBlock())return;
  const steamProfile=localStorage.getItem(profileStorageKey('gv-steam-profile-url'))||'';
  const steamConnected=Boolean(steamProfile);
  const nintendoConnected=Boolean(nintendoProfileReady);
  const steamButton=document.querySelector('[data-add-source="steam"]');const nintendoButton=document.querySelector('[data-add-source="nintendo"]');
  if(steamConnected)document.getElementById('steam-profile-url').value=steamProfile;
  if(steamButton)steamButton.hidden=!steamConnected;if(nintendoButton)nintendoButton.hidden=!nintendoConnected;
  document.getElementById('add-source-grid').hidden=!steamConnected&&!nintendoConnected;
  document.getElementById('add-source-empty').hidden=steamConnected||nintendoConnected;
  document.getElementById('add-source-steam-connect').hidden=steamConnected;
  document.getElementById('add-source-steam-error').textContent='';
  const modal=document.getElementById('add-source-modal');modal.classList.remove('hidden');
  requestAnimationFrame(()=>(steamConnected?steamButton:nintendoConnected?nintendoButton:document.getElementById('add-source-steam-url'))?.focus({preventScroll:true}));
}
function closeAddSourceModal(restoreFocus=true){document.getElementById('add-source-modal').classList.add('hidden');if(restoreFocus)document.getElementById('add-game-btn')?.focus({preventScroll:true});}
document.getElementById('add-game-btn').onclick=openAddSourceModal;
document.getElementById('add-source-cancel').onclick=()=>closeAddSourceModal();
document.getElementById('add-source-modal').addEventListener('keydown',event=>{
  if(event.key!=='Tab')return;
  const controls=[...document.querySelectorAll('#add-source-modal button,#add-source-modal input')].filter(node=>!node.disabled&&node.getClientRects().length);
  if(!controls.length)return;
  const first=controls[0],last=controls[controls.length-1];
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
});
document.getElementById('add-source-settings').onclick=()=>{closeAddSourceModal();settingsUi.setTab('integrations');openSettings();};
document.getElementById('add-source-steam-connect-btn').onclick=async()=>{
  const input=document.getElementById('add-source-steam-url');const error=document.getElementById('add-source-steam-error');const value=input.value.trim();
  if(!steamUtils.isValidSteamProfileUrl(value)){error.textContent=t('Встав повне https-посилання steamcommunity.com/id/… або /profiles/…');input.focus();return;}
  document.getElementById('steam-profile-url').value=value;
  closeAddSourceModal(false);
  await openSteamImport('profile');
};
document.getElementById('add-source-steam-url').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();document.getElementById('add-source-steam-connect-btn').click();}});
document.querySelectorAll('[data-add-source]').forEach(button=>button.addEventListener('click',async()=>{
  const source=button.dataset.addSource;closeAddSourceModal(false);
  if(source==='steam'){await openSteamImport('profile');return;}
  if(source==='nintendo'){document.getElementById('add-game-btn')?.focus({preventScroll:true});settingsUi.setTab('integrations');settingsUi.openIntegration('nintendo');openSettings();await loadNintendoHistory(true);return;}
  if(source==='rawg'){openAddModal();return;}
  if(source==='device'){
    const result=await window.launcher?.chooseExecutable?.();if(!result||result.canceled||!result.path){document.getElementById('add-game-btn')?.focus({preventScroll:true});return;}
    openAddModal();const input=document.getElementById('f-executable');input.value=result.path;document.getElementById('f-working-directory').value=result.path.replace(/[\\/][^\\/]+$/,'');document.getElementById('local-executable-group').style.display='block';const base=result.path.split(/[\\/]/).pop().replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ');document.getElementById('f-search').value=base;document.getElementById('f-title').value=base;try{const rawg=await searchRAWG(base);const match=bestRawgMatch(base,rawg?.results);if(match){document.getElementById('f-title').value=match.name||base;document.getElementById('f-search').value=match.name||base;if(match.background_image){document.getElementById('f-cover').value=match.background_image;showCoverPreview(match.background_image);}}}catch(error){console.warn('[RAWG] Local game lookup failed',error);}return;
  }
}));
document.getElementById('f-executable-choose')?.addEventListener('click',async()=>{
  const result=await window.launcher?.chooseExecutable?.();
  if(!result||result.canceled||!result.path)return;
  document.getElementById('f-executable').value=result.path;
  document.getElementById('local-executable-group').style.display='block';
  if(!document.getElementById('f-working-directory').value)document.getElementById('f-working-directory').value=result.path.replace(/[\\/][^\\/]+$/,'');
});
document.getElementById('modal-cancel').onclick=closeModal;
document.getElementById('modal-save').onclick=()=>{if(!guestBlock())saveModal();};
document.getElementById('d-close').onclick=closeDetail;
document.getElementById('d-companion-add').onclick=()=>addCompanion(detailId);
document.getElementById('d-play').onclick=()=>{if(guestBlock()||!detailId)return;if(activeGameId===detailId)stopTimer(false);else launchAndTrack(detailId);};
document.getElementById('d-review-edit').onclick=event=>setReviewEditing(event.currentTarget.getAttribute('aria-expanded')!=='true');
document.getElementById('d-history-toggle').onclick=event=>setDetailHistory(event.currentTarget.getAttribute('aria-expanded')!=='true');
document.getElementById('d-more').onclick=event=>{event.stopPropagation();if(guestBlock()||!detailId)return;const box=event.currentTarget.getBoundingClientRect();openGameMenu(detailId,box.left,box.bottom+6,event.currentTarget,true);};
document.getElementById('d-review-input').addEventListener('input',event=>{
  document.getElementById('d-review-preview').innerHTML=PRGReviewMarkdown.render(event.target.value);
  document.getElementById('d-review-state').textContent=t('Є незбережені зміни');
});
document.getElementById('d-review-preview').addEventListener('click',event=>{
  const link=event.target.closest('a[href]');if(!link)return;
  event.preventDefault();window.launcher?.openReviewLink?.(link.href);
});
document.getElementById('d-review-public').addEventListener('change',()=>{document.getElementById('d-review-state').textContent=t('Є незбережені зміни');});
document.querySelectorAll('[data-review-mark]').forEach(button=>button.onclick=()=>{
  const input=document.getElementById('d-review-input'),start=input.selectionStart,end=input.selectionEnd,selected=input.value.slice(start,end);
  const marks={bold:['**','**','жирний текст'],italic:['*','*','курсив'],heading:['### ','','Заголовок'],list:['- ','','Пункт списку'],quote:['> ','','Цитата'],link:['[','](https://example.com)','назва посилання']};
  const [before,after,fallback]=marks[button.dataset.reviewMark]||marks.bold;
  const insert=`${before}${selected||fallback}${after}`;
  input.setRangeText(insert,start,end,'select');input.focus();input.dispatchEvent(new Event('input',{bubbles:true}));
});
document.getElementById('d-save-review').onclick=()=>{
  if(guestBlock())return;
  const game=getGame(detailId);if(!game)return;
  const markdown=document.getElementById('d-review-input').value.trim();
  const isPublic=Boolean(markdown&&document.getElementById('d-review-public').checked);
  if(isPublic&&markdown.length>3000){document.getElementById('d-review-state').textContent=t('Для публікації скороти відгук до 3000 символів.');return;}
  if(!markdown)document.getElementById('d-review-public').checked=false;
  game.review={markdown,public:isPublic,updatedAt:Date.now()};
  save();pushToFb().catch(error=>console.warn('[Sync] Review update failed',error));
  detailSaved.review=document.getElementById('d-review-input').value;detailSaved.reviewPublic=isPublic;
  document.getElementById('d-review-state').textContent=t('Відгук збережено');
};
document.getElementById('detail-modal').addEventListener('wheel',event=>detailUi.scrollWheel(event,event.currentTarget),{passive:false});
document.getElementById('detail-modal').addEventListener('keydown',event=>detailFocus.onKeydown(event,event.currentTarget));
document.getElementById('d-save-notes').onclick=()=>{
  if(guestBlock())return;
  const game=getGame(detailId);if(!game)return;
  game.notes=document.getElementById('d-notes-input').value.trim()||null;
  detailSaved.notes=document.getElementById('d-notes-input').value;
  save();pushToFb();renderGrid();
  const btn=document.getElementById('d-save-notes');
  btn.textContent='Saved!';btn.style.color='var(--green)';
  setTimeout(()=>{btn.textContent='Save Notes';btn.style.color='';},1500);
};
document.getElementById('d-edit').onclick=()=>{if(!guestBlock()&&detailId)openEditModal(detailId,true);};
function editDetailTime(){if(!guestBlock()&&detailId){closeDetail(false);openTimeEditor(detailId);}}
document.getElementById('d-edit-time').onclick=()=>{editDetailTime();if(!document.getElementById('time-modal').classList.contains('hidden'))document.getElementById('as-h').focus();};
function deleteDetailGame(){
  if(guestBlock()||!detailId)return;
  if(activeGameId===detailId)stopTimer(true);
  games=games.filter(g=>g.id!==detailId);
  save();pushToFb();buildFilterBar();renderGrid();updateStats();updateSessionBar();closeDetail();
}
document.getElementById('time-cancel').onclick=()=>{document.getElementById('time-modal').classList.add('hidden');closeDetail();};
document.getElementById('time-save').onclick=saveTimeEditor;
document.getElementById('sb-pause').onclick=()=>{if(!guestBlock())stopTimer(false);};
document.getElementById('refetch-tags-btn').onclick=()=>{
  // Reset modal state
  document.getElementById('refetch-progress').style.display='none';
  document.getElementById('refetch-log').style.display='none';
  const startBtn=document.getElementById('refetch-start');
  startBtn.disabled=false;startBtn.textContent='Start';startBtn.style.background='';startBtn.style.color='';
  document.getElementById('refetch-modal').classList.remove('hidden');
};
document.getElementById('refetch-cancel').onclick=()=>document.getElementById('refetch-modal').classList.add('hidden');
document.getElementById('refetch-start').onclick=()=>{if(!guestBlock())refetchAllTags();};
const undoMergeButton=document.getElementById('undo-merge-btn');
if(undoMergeButton){undoMergeButton.disabled=!localStorage.getItem(profileStorageKey('gv-last-merge-backup'));undoMergeButton.onclick=()=>{if(!guestBlock()&&restoreLastMerge())undoMergeButton.textContent=t('Скасовано');};}
document.getElementById('find-duplicates-btn')?.addEventListener('click',()=>openDuplicateCenter());
document.getElementById('duplicate-close')?.addEventListener('click',()=>document.getElementById('duplicate-modal')?.classList.add('hidden'));
document.getElementById('duplicate-close-bottom')?.addEventListener('click',()=>document.getElementById('duplicate-modal')?.classList.add('hidden'));

document.getElementById('f-bar-year').onchange=e=>{yearFilter=e.target.value==='all'?'all':parseInt(e.target.value);saveLibraryFilters();buildFilterBar();renderGrid();updateStats();};
document.getElementById('f-bar-rating').onchange=e=>{ratingFilter=e.target.value;saveLibraryFilters();buildFilterBar();renderGrid();updateStats();};
document.getElementById('f-bar-length').onchange=e=>{lengthFilter=e.target.value;saveLibraryFilters();buildFilterBar();renderGrid();updateStats();};
document.getElementById('f-bar-platform').onchange=e=>{platformFilter=e.target.value;saveLibraryFilters();buildFilterBar();renderGrid();updateStats();};
document.getElementById('library-search').oninput=e=>{libraryQuery=e.target.value.trim().toLocaleLowerCase();renderGrid();updateStats();};
// LIBRARY SHORTCUTS: Ctrl+F or / to search, Enter opens the first game found,
// Esc clears the search, Ctrl+N adds a game. Not while a dialog is open.
const dialogOpen=()=>Boolean(document.querySelector('.modal-overlay:not(.hidden)'))||couchMode?.isOpen?.()||document.getElementById('login-overlay').style.display==='flex';
document.getElementById('library-search').addEventListener('keydown',event=>{
  if(event.key==='Enter'&&!event.isComposing){const first=libraryQuery?getFilteredGames()[0]:null;if(first){event.preventDefault();openDetail(first.id);}}
  else if(event.key==='Escape'&&event.target.value){event.preventDefault();event.stopPropagation();event.target.value='';libraryQuery='';renderGrid();updateStats();}
});
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.altKey||event.metaKey||dialogOpen()||document.getElementById('page-browser')?.classList.contains('active'))return;
  const typing=/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)||event.target.isContentEditable;
  if((event.ctrlKey&&!event.shiftKey&&event.code==='KeyF')||(!event.ctrlKey&&event.key==='/'&&!typing)){event.preventDefault();setMainPage('library');const search=document.getElementById('library-search');search.focus();search.select();}
  else if(event.ctrlKey&&!event.shiftKey&&event.code==='KeyN'&&!guestBlock()){event.preventDefault();openAddSourceModal();}
});
// Right click (or the menu key) on a card: play, open, edit, status.
document.getElementById('game-grid').addEventListener('contextmenu',event=>{
  const card=event.target.closest('.game-card');if(!card||guestBlock())return;
  event.preventDefault();
  const box=card.getBoundingClientRect(),keyboard=event.clientX===0&&event.clientY===0||event.button===-1;
  openGameMenu(card.dataset.id,keyboard?box.left+20:event.clientX,keyboard?box.top+20:event.clientY,card);
});
document.getElementById('filter-toggle').onclick=()=>{const bar=document.getElementById('library-extra-filters');const button=document.getElementById('filter-toggle');const collapsed=bar.classList.toggle('is-collapsed');bar.inert=collapsed;button.setAttribute('aria-expanded',String(!collapsed));};
document.getElementById('quickplay-toggle').checked=showQuickPlay;
document.getElementById('quickplay-toggle').onchange=e=>{showQuickPlay=e.target.checked;localStorage.setItem('gv-show-quickplay-v1',showQuickPlay?'1':'0');buildFilterBar();renderGrid();updateStats();};
// Card size: the smallest card width; the grid fits as many cards as the window allows.
const CARD_SIZE_KEY='gv-card-size-v1';
function applyCardSize(value){const size=Math.min(360,Math.max(180,Math.round((Number(value)||230)/10)*10));document.getElementById('game-grid').style.setProperty('--card-size',size+'px');return size;}
{const input=document.getElementById('card-size');input.value=String(applyCardSize(localStorage.getItem(CARD_SIZE_KEY)));input.oninput=()=>localStorage.setItem(CARD_SIZE_KEY,String(applyCardSize(input.value)));}
document.getElementById('library-sort').value=librarySort;document.getElementById('library-sort').onchange=e=>{librarySort=e.target.value;localStorage.setItem('gv-library-sort-v1',librarySort);renderGrid();};
document.querySelectorAll('.platform-opt').forEach(opt=>opt.onclick=()=>setPlatformUI(opt.dataset.val));
// The rating has its own card now, so a click saves it at once.
document.querySelectorAll('.rating-btn').forEach(btn=>btn.onclick=()=>{
  const game=getGame(detailId),value=parseInt(btn.dataset.val)||null;if(!game||guestBlock())return;
  setRatingUI(value||0);if((game.rating||null)===value)return;
  game.rating=value;renderDetailRating(game);save();pushToFb().catch(error=>console.warn('[Sync] Rating update failed',error));renderGrid();updateStats();
});
document.getElementById('cover-clear').onclick=()=>{document.getElementById('f-cover').value='';showCoverPreview('');};
document.getElementById('f-cover').oninput=e=>showCoverPreview(e.target.value.trim());
document.getElementById('f-search').addEventListener('input',e=>{
  const q=e.target.value.trim();clearTimeout(searchTimeout);
  if(!q){document.getElementById('search-results').classList.add('hidden');return;}
  const box=document.getElementById('search-results');box.innerHTML='<div class="sr-msg">Searching...</div>';box.classList.remove('hidden');
  searchTimeout=setTimeout(async()=>{const d=await searchRAWG(q);showSearchResults(d);},400);
});
document.addEventListener('click',e=>{const modal=document.getElementById('game-modal');if(!modal.classList.contains('hidden')&&!document.querySelector('.search-wrap').contains(e.target))document.getElementById('search-results').classList.add('hidden');});
document.addEventListener('click',event=>{if(!event.target.closest('.quick-status-menu,.status-control'))closeQuickStatusMenu();});
function setStatusFilter(status){
  filter=status;saveLibraryFilters();
  document.querySelectorAll('.filter-tab').forEach(btn=>btn.classList.toggle('active',btn.dataset.filter===status));
  renderGrid();updateStats();
}
document.querySelectorAll('.filter-tab').forEach(btn=>{btn.onclick=()=>setStatusFilter(btn.dataset.filter);});
function setMainPage(page){
  document.querySelectorAll('.main-tab').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.getElementById('page-'+page).classList.add('active');
  if(page==='stats')renderStatsPage();
  if(page==='downloads'){renderDownloadsPage();refreshDownloads();}
  translateDom(document.getElementById('page-'+page));
}
const nintendoSyncStatus=document.getElementById('nintendo-sync-status');
const nintendoConnectBtn=document.getElementById('nintendo-connect-btn');
function setNintendoSyncStatus(text,ready=false){if(nintendoSyncStatus){nintendoSyncStatus.dataset.sourceText=text;nintendoSyncStatus.textContent=t(text);nintendoSyncStatus.classList.toggle('ready',ready);}}
function setNintendoLastSync(ts){const el=document.getElementById('nintendo-last-sync');if(el)el.textContent=ts?`${currentLanguage==='en'?'Last sync':'Остання синхронізація'}: ${new Date(ts).toLocaleString(currentLanguage==='en'?'en-US':'uk-UA')}`:t('Остання синхронізація: ще не виконувалась');}
setNintendoLastSync(Number(localStorage.getItem(profileStorageKey('gv-nintendo-last-sync-v1'))||0));
let nintendoHistoryData=[];
let nintendoIgnoredIds=new Set(JSON.parse(localStorage.getItem(profileStorageKey('gv-nintendo-ignored-v1'))||'[]'));
let nintendoNotifiedIds=new Set(JSON.parse(localStorage.getItem(profileStorageKey('gv-nintendo-notified-v1'))||'[]'));
let nintendoPendingNotice=JSON.parse(localStorage.getItem(profileStorageKey('gv-nintendo-pending-notice-v1'))||'[]');
function showNintendoToast(items){
  if(!items.length||document.visibilityState!=='visible')return;
  const old=document.getElementById('nintendo-toast');old?.remove();
  const toast=document.createElement('div');toast.id='nintendo-toast';toast.style.cssText='position:fixed;right:22px;bottom:22px;z-index:500;background:var(--bg2);border:1px solid var(--accent);border-radius:10px;padding:13px 16px;box-shadow:0 12px 35px rgba(0,0,0,.45);color:var(--text);font-size:13px;max-width:360px';
  toast.textContent=`Nintendo Sync: нових ігор ${items.length} · відкрий вкладку Nintendo Sync`;document.body.appendChild(toast);setTimeout(()=>toast.remove(),7000);
}
function notifyNintendoNewGames(items){
  const fresh=items.filter(item=>!nintendoNotifiedIds.has(item.id));if(!fresh.length)return;
  fresh.forEach(item=>nintendoNotifiedIds.add(item.id));localStorage.setItem(profileStorageKey('gv-nintendo-notified-v1'),JSON.stringify([...nintendoNotifiedIds]));
  nintendoPendingNotice=[...nintendoPendingNotice,...fresh].slice(-40);localStorage.setItem(profileStorageKey('gv-nintendo-pending-notice-v1'),JSON.stringify(nintendoPendingNotice));
  if(document.visibilityState==='visible'){showNintendoToast(nintendoPendingNotice);nintendoPendingNotice=[];localStorage.removeItem(profileStorageKey('gv-nintendo-pending-notice-v1'));}
}
function normalizeNintendoHistory(data){return nintendoUtils.normalizeNintendoHistory(data);}
function extractNintendoDaily(item){return nintendoUtils.extractNintendoDaily(item);}
function renderNintendoHistoryPreview(includeIgnored=false){
  const box=document.getElementById('nintendo-history-preview');if(!box)return;
  const visible=nintendoHistoryData.filter(item=>includeIgnored||!nintendoIgnoredIds.has(item.id));
  if(!visible.length){box.classList.remove('hidden');feedbackUi.renderState(box,'empty',{title:'Нових ігор для імпорту немає',detail:'Для повного списку натисни «Запросити весь список».',icon:'✓'});return;}
  box.classList.remove('hidden');
  box.innerHTML=`<div class="nintendo-preview-title">${t('Знайдено')} ${visible.length} ${t('ігор — обери та задай статус')}</div><div class="nintendo-preview-list">${visible.map((g,i)=>`<div class="nintendo-preview-row"><input type="checkbox" id="nintendo-pick-${i}" data-ni="${i}"><label for="nintendo-pick-${i}">${escapeHltbHtml(g.title)}</label><small>${g.minutes?`${Math.round(g.minutes/60*10)/10} ${t('год')}`:t('час не вказано')} · ${escapeHltbHtml(g.platform)}</small><select class="filter-select" aria-label="${t('Статус для')} ${escapeHltbHtml(g.title)}"><option>Backlog</option><option>Playing</option><option>Completed</option></select></div>`).join('')}</div><div class="nintendo-preview-actions"><button class="btn btn-ghost btn-sm" type="button" id="nintendo-select-all">${t('Обрати всі')}</button><button class="btn btn-primary btn-sm" type="button" id="nintendo-import-btn" disabled>${t('Імпортувати вибране')} (0)</button></div><label class="nintendo-ignore-choice"><input type="checkbox" id="nintendo-ignore-unselected"> ${t('Не пропонувати необрані ігри знову')}</label>`;
  const choices=[...box.querySelectorAll('.nintendo-preview-row input[type="checkbox"]')];
  const importButton=document.getElementById('nintendo-import-btn');
  const selectAll=document.getElementById('nintendo-select-all');
  const updateSelection=()=>{const count=choices.filter(input=>input.checked).length;importButton.disabled=!count;importButton.textContent=`${t('Імпортувати вибране')} (${count})`;selectAll.textContent=t(count===choices.length?'Зняти вибір':'Обрати всі');};
  choices.forEach(input=>input.addEventListener('change',updateSelection));
  selectAll.onclick=()=>{const checked=!choices.every(input=>input.checked);choices.forEach(input=>{input.checked=checked;});updateSelection();};
  importButton.onclick=()=>{if(guestBlock())return;let added=0;const ignoreUnselected=document.getElementById('nintendo-ignore-unselected').checked;choices.forEach(input=>{const item=visible[Number(input.dataset.ni)];if(!item)return;if(!input.checked){if(ignoreUnselected)nintendoIgnoredIds.add(item.id);return;}nintendoIgnoredIds.delete(item.id);if(games.some(g=>g.nintendoTitleId===item.id||g.title.trim().toLocaleLowerCase()===item.title.trim().toLocaleLowerCase()))return;const status=input.closest('.nintendo-preview-row').querySelector('select').value||'Backlog';const firstPlayedAt=Date.parse(item.raw?.firstPlayedAt||'');const lastPlayedAt=Date.parse(item.lastPlayedAt||'');games.unshift({id:uid(),title:item.title,status,platform:item.platform,cover:item.cover||null,notes:null,genres:[],tags:['Nintendo Sync'],rating:null,steamAppId:null,nintendoTitleId:item.id,nintendoLastSeenMinutes:item.minutes,nintendoLastSeenPlayedAt:Number.isFinite(lastPlayedAt)?lastPlayedAt:null,nintendoLastSync:Date.now(),playtime:item.minutes*60000,sessions:[],lastPlayed:Number.isFinite(lastPlayedAt)?lastPlayedAt:(Number.isFinite(firstPlayedAt)?firstPlayedAt:null),added:Date.now()});added++;});localStorage.setItem(profileStorageKey('gv-nintendo-ignored-v1'),JSON.stringify([...nintendoIgnoredIds]));if(added){save();pushToFb();buildFilterBar();renderGrid();updateStats();}setNintendoSyncStatus(`${t('Імпортовано')} ${added} ${t('нових ігор')}`,true);};
}
async function loadNintendoHistory(includeIgnored=false){
  const owner=currentUser?.uid;
  setNintendoSyncStatus('Завантажуємо play activity…');
  try{const result=await window.launcher.fetchNintendoHistory();if(owner!==currentUser?.uid)return false;if(result?.authRequired){requireNintendoReconnect();return false;}if(result?.ok){nintendoHistoryData=normalizeNintendoHistory(result.data||{});setNintendoSyncStatus(`Play activity отримано · ${nintendoHistoryData.filter(item=>includeIgnored||!nintendoIgnoredIds.has(item.id)).length} записів`,true);renderNintendoHistoryPreview(includeIgnored);return true;}setNintendoSyncStatus(`Nintendo API: ${result?.error||'невідома помилка'}`);}catch(error){console.error('[Nintendo] Play activity failed:',error);setNintendoSyncStatus('Не вдалося завантажити play activity');}return false;
}
let nintendoSyncTimer=null,nintendoProfileReady=false,nintendoAuthRequired=false;
function requireNintendoReconnect(){
  nintendoAuthRequired=true;
  clearInterval(nintendoSyncTimer);nintendoSyncTimer=null;
  nintendoConnectBtn.textContent=t('Повторно увійти в Nintendo');
  nintendoConnectBtn.dataset.checking='0';nintendoConnectBtn.disabled=false;
  setNintendoSyncStatus('Nintendo-сесія недійсна. Увійди повторно; ігри й час залишаться.');
}
function startNintendoAutoSync(){
  if(nintendoSyncTimer)clearInterval(nintendoSyncTimer);
  nintendoSyncTimer=null;
  if(nintendoAuthRequired||localStorage.getItem(profileStorageKey('gv-nintendo-auto-sync-v1'))==='0')return;
  setTimeout(()=>syncNintendoLibrary({announce:false}),2000);
  const mins=Number(localStorage.getItem(profileStorageKey('gv-nintendo-sync-interval-v1'))||30);nintendoSyncTimer=setInterval(()=>syncNintendoLibrary({announce:false}),Math.max(5,mins)*60*1000);
}
async function syncNintendoLibrary({showIgnored=false,announce=true}={}){
  if(!nintendoProfileReady||nintendoAuthRequired)return false;
  const owner=currentUser?.uid;
  if(!window.launcher?.fetchNintendoHistory)return false;
  try{
    const result=await window.launcher.fetchNintendoHistory();if(owner!==currentUser?.uid)return false;if(result?.authRequired){requireNintendoReconnect();return false;}if(!result?.ok)throw new Error(result?.error||'Nintendo API error');
    if(owner!==currentUser?.uid||!nintendoProfileReady)return false;
    const incoming=normalizeNintendoHistory(result.data||{});let changed=0,matched=0;const pending=[],updatedTitles=[];
    incoming.forEach(item=>{
      const game=nintendoUtils.matchGame(games,item);
      if(!game){if((showIgnored||!nintendoIgnoredIds.has(item.id))&&nintendoUtils.isOfferable(item))pending.push(item);return;}
      matched++;
      addGameSource(game,{type:'nintendo',id:String(item.id),platform:item.platform||'Nintendo Switch'});
      const applied=nintendoUtils.applyNintendoItem(game,item,{now:Date.now()});changed+=applied.changed;if(applied.updated)updatedTitles.push(game.title);
    });
    nintendoHistoryData=incoming;
    localStorage.setItem(profileStorageKey('gv-nintendo-last-sync-v1'),String(Date.now()));setNintendoLastSync(Date.now());
    if(changed){save();pushToFb();renderGrid();updateStats();}
    const updatedLabel=updatedTitles.length?` · ${updatedTitles.slice(0,2).join(', ')}${updatedTitles.length>2?'…':''}`:'';
    if(pending.length){renderNintendoHistoryPreview(showIgnored);if(!showIgnored)notifyNintendoNewGames(pending);setNintendoSyncStatus(`Nintendo sync: ${incoming.length} записів · знайдено ${matched} · оновлено ${changed}${updatedLabel} · нових ${pending.length}`,true);}
    else if(announce)setNintendoSyncStatus(`Nintendo sync: ${incoming.length} записів · знайдено ${matched} · оновлено ${changed}${updatedLabel}`,true);
    console.info('[Nintendo] Sync summary', { records: incoming.length, matched, changed, pending: pending.length });
    return true;
  }catch(error){console.error('[Nintendo] Background sync failed:',error);if(announce){const detail=/^Nintendo (?:session-token|access-token|play-history|request) HTTP \d{3}(?: \([a-zA-Z0-9_.-]{1,64}\))?$/.test(error?.message||'')?error.message:null;setNintendoSyncStatus(detail?`Nintendo API: ${detail}`:'Nintendo sync тимчасово недоступний');}return false;}
}
document.getElementById('nintendo-covers-btn')?.addEventListener('click',async()=>{if(guestBlock())return;const targets=games.filter(g=>g.tags?.includes('Nintendo Sync')&&!g.cover);if(!targets.length){setNintendoSyncStatus('Усі Nintendo-ігри вже мають обкладинки',true);return;}const btn=document.getElementById('nintendo-covers-btn');btn.disabled=true;let found=0;for(const game of targets){try{const data=await searchRAWG(game.title);const image=data?.results?.[0]?.background_image;if(image){game.cover=image;found++;}await new Promise(resolve=>setTimeout(resolve,250));}catch{}}save();pushToFb();renderGrid();updateStats();btn.disabled=false;setNintendoSyncStatus(`Обкладинки оновлено: ${found} з ${targets.length}`,true);});
document.getElementById('nintendo-full-sync-btn')?.addEventListener('click',()=>loadNintendoHistory(true));

// WHY NOT SYNCED: every Nintendo record with what the launcher does with it,
// and a way to link it to a card or stop ignoring it.
const NINTENDO_STATES={linked:'Рахується',matches:'Рахуватиметься з наступної синхронізації',ignored:'Ігнорується',addon:'Доповнення або ще не грали',unlinked:'Картка є, але не прив’язана',new:'Картки немає'};
async function checkNintendoSync(){
  const box=document.getElementById('nintendo-check');
  if(!(await loadNintendoHistory(true)))return;
  document.getElementById('nintendo-history-preview').classList.add('hidden');
  box.hidden=false;renderNintendoCheck();
}
function renderNintendoCheck(){
  const box=document.getElementById('nintendo-check');
  const order=['unlinked','ignored','new','matches','linked','addon'];
  const rows=nintendoUtils.diagnose(nintendoHistoryData,games,nintendoIgnoredIds).sort((a,b)=>order.indexOf(a.state)-order.indexOf(b.state)||a.item.title.localeCompare(b.item.title));
  const cards=[...games].sort((a,b)=>a.title.localeCompare(b.title,'uk'));
  box.replaceChildren(...rows.map(({item,state,game})=>{
    const row=document.createElement('div');row.className=`nintendo-check-row is-${state}`;
    const title=document.createElement('b');title.textContent=item.title;
    const note=document.createElement('span');note.textContent=`${item.minutes?`${Math.round(item.minutes/6)/10} ${t('год')} · `:''}${t(NINTENDO_STATES[state])}${game?` · ${game.title} (${game.platform||'PC'})`:''}`;
    row.append(title,note);
    if(state==='ignored'){const back=document.createElement('button');back.type='button';back.className='btn btn-ghost btn-sm';back.textContent=t('Не ігнорувати');back.onclick=()=>{nintendoIgnoredIds.delete(item.id);localStorage.setItem(profileStorageKey('gv-nintendo-ignored-v1'),JSON.stringify([...nintendoIgnoredIds]));renderNintendoCheck();};row.append(back);}
    if(state!=='linked'&&state!=='matches'){
      const form=document.createElement('div');form.className='nintendo-check-link';
      const select=document.createElement('select');select.className='filter-select';select.setAttribute('aria-label',`${t('Картка для')} ${item.title}`);
      select.append(...[['',t('Вибери картку…')],...cards.map(card=>[card.id,`${card.title} · ${card.platform||'PC'}`])].map(([value,label])=>{const option=document.createElement('option');option.value=value;option.textContent=label;return option;}));
      if(game)select.value=game.id;
      const label=document.createElement('label'),add=document.createElement('input');add.type='checkbox';label.append(add,` ${t('додати час, що вже є')}`);
      const link=document.createElement('button');link.type='button';link.className='btn btn-ghost btn-sm';link.textContent=t('Прив’язати');
      link.onclick=()=>{
        const target=getGame(select.value);
        if(!target||guestBlock()||!nintendoUtils.linkTitle(target,item,{addTime:add.checked}))return;
        addGameSource(target,{type:'nintendo',id:String(item.id),platform:item.platform||'Nintendo Switch'});
        nintendoIgnoredIds.delete(item.id);localStorage.setItem(profileStorageKey('gv-nintendo-ignored-v1'),JSON.stringify([...nintendoIgnoredIds]));
        save();pushToFb();renderGrid();updateStats();renderNintendoCheck();
        setNintendoSyncStatus(`${item.title} → ${target.title}`,true);
      };
      form.append(select,label,link);row.append(form);
    }
    return row;
  }));
  if(!rows.length)feedbackUi.renderState(box,'empty',{title:'Nintendo не повернула жодної гри',detail:'',icon:'—'});
}
document.getElementById('nintendo-check-btn')?.addEventListener('click',checkNintendoSync);

// NINTENDO 3DS: the PRG 3DS homebrew sends the console's play history over
// the home network to the main process, which parses it and keeps it until
// this window merges it (n3ds-utils.js). The receiver is off by default.
function renderN3dsStatus(status){
  const box=document.getElementById('n3ds-status');const toggle=document.getElementById('n3ds-enabled');if(!box||!toggle||!status)return;
  toggle.checked=Boolean(status.enabled);
  const en=currentLanguage==='en';
  box.replaceChildren();
  if(status.error){box.textContent=status.error==='port-in-use'?(en?`Port ${status.port} is taken by another app.`:`Порт ${status.port} зайнятий іншою програмою.`):t('Не вдалося ввімкнути приймання даних.');return;}
  if(!status.enabled){box.textContent=t('Вимкнено. Увімкни, коли надсилатимеш дані з 3DS.');return;}
  const rows=[[t('Адреса ПК'),status.addresses.length?status.addresses.join(', '):t('Немає підключення до мережі')],[t('Порт'),String(status.port)],[t('Код спарювання'),status.code]];
  rows.forEach(([label,value])=>{const row=document.createElement('div');const name=document.createElement('span');name.textContent=`${label}: `;const code=document.createElement('code');code.textContent=value;row.append(name,code);box.appendChild(row);});
}
async function loadN3dsSettings(){if(window.launcher?.getN3dsStatus)renderN3dsStatus(await window.launcher.getN3dsStatus());const last=Number(localStorage.getItem(profileStorageKey('gv-n3ds-last-import-v1'))||0);const label=document.getElementById('n3ds-last');if(label)label.textContent=last?`${currentLanguage==='en'?'Last import':'Останній імпорт'}: ${new Date(last).toLocaleString(currentLanguage==='en'?'en-US':'uk-UA')}`:t('Даних з 3DS ще не було.');}
async function importN3dsPending(){
  if(isGuest||!currentUser||!window.launcher?.takeN3dsPending)return;
  const pending=await window.launcher.takeN3dsPending();if(!pending)return;
  const result=n3dsUtils.mergeUpload(games,pending,{now:Date.now(),makeId:uid});
  if(result.added.length||result.updated.length){save();pushToFb();buildFilterBar();renderGrid();updateStats();}
  localStorage.setItem(profileStorageKey('gv-n3ds-last-import-v1'),String(Date.now()));loadN3dsSettings();
  const en=currentLanguage==='en';
  feedbackUi.announce(en?`3DS: ${result.sessions} new sessions · ${result.added.length} new games · ${result.updated.length} updated`:`3DS: нових сесій ${result.sessions} · нових ігор ${result.added.length} · оновлено ${result.updated.length}`);
}
window.launcher?.onN3dsUploaded?.(()=>importN3dsPending());
document.getElementById('n3ds-enabled')?.addEventListener('change',async event=>{if(guestBlock()){event.target.checked=false;return;}renderN3dsStatus(await window.launcher?.setN3dsEnabled?.(event.target.checked));});
document.getElementById('n3ds-new-code')?.addEventListener('click',async()=>{if(guestBlock())return;renderN3dsStatus(await window.launcher?.newN3dsCode?.());});
document.getElementById('nintendo-sync-now-btn')?.addEventListener('click',()=>syncNintendoLibrary({announce:true}));
const nintendoAutoSync=document.getElementById('nintendo-auto-sync'),nintendoSyncInterval=document.getElementById('nintendo-sync-interval');
if(nintendoAutoSync)nintendoAutoSync.checked=localStorage.getItem(profileStorageKey('gv-nintendo-auto-sync-v1'))!=='0';if(nintendoSyncInterval)nintendoSyncInterval.value=localStorage.getItem(profileStorageKey('gv-nintendo-sync-interval-v1'))||'30';
nintendoAutoSync?.addEventListener('change',()=>{localStorage.setItem(profileStorageKey('gv-nintendo-auto-sync-v1'),nintendoAutoSync.checked?'1':'0');startNintendoAutoSync();});
nintendoSyncInterval?.addEventListener('change',()=>{localStorage.setItem(profileStorageKey('gv-nintendo-sync-interval-v1'),nintendoSyncInterval.value);startNintendoAutoSync();});
document.getElementById('nintendo-disconnect-btn')?.addEventListener('click',async()=>{if(!confirm('Від’єднати Nintendo Account і видалити локальний токен?'))return;await window.launcher.disconnectNintendo();setNintendoSyncStatus('Nintendo Account від’єднано');nintendoConnectBtn.textContent='Підключити Nintendo Account';nintendoConnectBtn.dataset.checking='0';setNintendoLastSync(0);localStorage.removeItem(profileStorageKey('gv-nintendo-last-sync-v1'));});
function validateBackupData(data){
  if(!data||!Array.isArray(data.games))return {ok:false,error:'Backup має неправильну структуру.'};
  const backupGames=canonical.extractGames(data);
  if(backupGames.length>100000)return {ok:false,error:'Backup має неправильну структуру.'};
  const ids=new Set();
  for(const game of backupGames){if(!game||!String(game.id||'').trim()||!String(game.title||'').trim()||ids.has(String(game.id)))return {ok:false,error:'Backup містить пошкоджену або дубльовану гру.'};ids.add(String(game.id));if(game.sessions&&!Array.isArray(game.sessions))return {ok:false,error:'Backup містить пошкоджений журнал сесій.'};}
  return {ok:true};
}
// Library export (library-export.js): the browser download asks where to save.
function exportLibrary(kind){
  if(guestBlock())return;
  const tools=window.createLibraryExport();const rows=tools.exportGames(games);
  const text=kind==='csv'?tools.toCsv(rows):tools.toJson(rows);
  const blob=new Blob([text],{type:kind==='csv'?'text/csv;charset=utf-8':'application/json'});
  const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`PRGLauncher library ${new Date().toISOString().slice(0,10)}.${kind}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
  feedbackUi.announce(currentLanguage==='en'?`Exported ${rows.length} games`:`Експортовано ігор: ${rows.length}`);
}
document.getElementById('export-library-csv')?.addEventListener('click',()=>exportLibrary('csv'));
document.getElementById('export-library-json')?.addEventListener('click',()=>exportLibrary('json'));
document.getElementById('export-backup-btn')?.addEventListener('click',async()=>{const backup=canonical.buildCanonicalSnapshot({games:schema.migrateGames(games),schemaVersion:schema.CURRENT_SCHEMA_VERSION,profile:{language:currentLanguage,theme:localStorage.getItem('gv-theme')||'neon',scale:localStorage.getItem('gv-ui-scale-v1')||localStorage.getItem('gv-ui-scale')||'1'},integrations:{steamProfile:localStorage.getItem(profileStorageKey('gv-steam-profile-url'))||null,backloggdProfile:localStorage.getItem(profileStorageKey('gv-backloggd-profile-url'))||null,nintendoConnected:Boolean(nintendoProfileReady)}});const result=await window.launcher.exportBackup({...backup,createdAt:Date.now(),theme:localStorage.getItem('gv-theme')||'neon',nintendoIgnoredIds:[...nintendoIgnoredIds]});if(result?.ok)setNintendoSyncStatus('Backup збережено',true);else if(!result?.canceled)setNintendoSyncStatus(`Backup error: ${result?.error||'невідома помилка'}`);});
document.getElementById('import-backup-btn')?.addEventListener('click',async()=>{const result=await window.launcher.importBackup();if(result?.canceled)return;if(!result?.ok){setNintendoSyncStatus(`Import error: ${result?.error||'невідома помилка'}`);return;}const validation=validateBackupData(result.data);if(!validation.ok){setNintendoSyncStatus(`Import error: ${validation.error}`);return;}const backupGames=canonical.extractGames(result.data);if(!confirm(`Імпортувати ${backupGames.length} ігор і замінити поточний локальний каталог?`))return;games=schema.migrateGames(backupGames);if(Array.isArray(result.data.nintendoIgnoredIds)){nintendoIgnoredIds=new Set(result.data.nintendoIgnoredIds);localStorage.setItem(profileStorageKey('gv-nintendo-ignored-v1'),JSON.stringify([...nintendoIgnoredIds]));}if(result.data.theme)applyTheme(result.data.theme);save();pushToFb();buildFilterBar();renderGrid();updateStats();setNintendoSyncStatus('Backup імпортовано',true);});
document.getElementById('export-diagnostics-btn')?.addEventListener('click',async()=>{
  const payload={schemaVersion:1,
    library:{gameCount:games.length,sessionCount:games.reduce((sum,game)=>sum+(Array.isArray(game.sessions)?game.sessions.length:0),0),syncStatus:syncActive?'active':navigator.onLine===false?'offline':'waiting',pendingWrites:syncState.isDirty(),lastLocalChange:localStorage.getItem(profileStorageKey('gv-local-ts'))||null},
    integrations:{steamConnected:Boolean(localStorage.getItem(profileStorageKey('gv-steam-profile-url'))),nintendoConnected:Boolean(nintendoProfileReady),backloggdConnected:Boolean(localStorage.getItem(profileStorageKey('gv-backloggd-profile-url')))},
    runtime:{language:currentLanguage,theme:localStorage.getItem('gv-theme')||'neon',scale:localStorage.getItem('gv-ui-scale-v1')||'1'},
    performance:perfMetrics.snapshot()};
  const result=await window.launcher?.exportDiagnostics?.(payload);
  if(result?.ok)setNintendoSyncStatus('Діагностику збережено',true);
  else if(!result?.canceled)setNintendoSyncStatus(`Diagnostics error: ${result?.error||'невідома помилка'}`);
});
const updateStatusLabel=document.getElementById('update-status-label'),downloadUpdateBtn=document.getElementById('download-update-btn'),installUpdateBtn=document.getElementById('install-update-btn');
document.getElementById('check-update-btn')?.addEventListener('click',async()=>{updateStatusLabel.textContent='Перевіряємо оновлення…';const result=await window.launcher.checkForUpdates();if(result.status==='available'){updateStatusLabel.textContent=`Доступна версія ${result.version}`;downloadUpdateBtn.style.display='inline-flex';}else if(result.status==='latest')updateStatusLabel.textContent='Встановлена остання версія';else updateStatusLabel.textContent=result.message||result.error||'Перевірка недоступна';});
downloadUpdateBtn?.addEventListener('click',async()=>{downloadUpdateBtn.disabled=true;updateStatusLabel.textContent='Завантаження оновлення…';await window.launcher.downloadUpdate();});
installUpdateBtn?.addEventListener('click',()=>window.launcher.installUpdate());
window.launcher?.onUpdateStatus?.(status=>{if(status.status==='downloaded'){updateStatusLabel.textContent=`Версія ${status.version} завантажена`;downloadUpdateBtn.style.display='none';installUpdateBtn.style.display='inline-flex';}else if(status.status==='downloading')updateStatusLabel.textContent=`Завантаження: ${status.percent||0}%`;else if(status.status==='installing'){updateStatusLabel.textContent='Встановлюємо оновлення…';downloadUpdateBtn.style.display='none';installUpdateBtn.style.display='none';}});
document.getElementById('sync-conflict-cloud')?.addEventListener('click',acceptRemoteSyncConflict);
document.getElementById('sync-conflict-local')?.addEventListener('click',keepLocalSyncConflict);
nintendoConnectBtn?.addEventListener('click',async()=>{
  if(!window.launcher?.openNintendoAuth){setNintendoSyncStatus('Потрібна нова версія лаунчера');return;}
  const checking=nintendoConnectBtn.dataset.checking==='1';
  if(nintendoConnectBtn.dataset.checking==='2'){
    setNintendoSyncStatus('Завантажуємо play activity…'); nintendoConnectBtn.disabled=true;
    try{
      const result=await window.launcher.fetchNintendoHistory();
      if(result?.authRequired){requireNintendoReconnect();}
      else if(result?.ok){nintendoHistoryData=normalizeNintendoHistory(result.data||{});setNintendoSyncStatus(`Play activity отримано · ${nintendoHistoryData.length} записів`,true);nintendoConnectBtn.textContent='Play activity завантажено';renderNintendoHistoryPreview();}
      else {setNintendoSyncStatus(`Nintendo API: ${result?.error||'невідома помилка'}`);nintendoConnectBtn.disabled=false;}
    }catch(error){console.error('[Nintendo] Play activity failed:',error);setNintendoSyncStatus('Не вдалося завантажити play activity');nintendoConnectBtn.disabled=false;}
    return;
  }
  if(checking){
    setNintendoSyncStatus('Перевіряємо Nintendo-сесію…');
    try{
      const result=await window.launcher.nintendoAuthStatus();
      if(nintendoAuthRequired){requireNintendoReconnect();return;}
      if(result?.connected){setNintendoSyncStatus('Nintendo Account авторизовано',true);nintendoConnectBtn.textContent='Сесію підтверджено';nintendoConnectBtn.dataset.checking='0';nintendoConnectBtn.disabled=false;return;}
      setNintendoSyncStatus('Сесію не знайдено — заверши вхід у вікні Nintendo');
      nintendoConnectBtn.disabled=false;
    }catch(error){console.error('[Nintendo] Session check failed:',error);setNintendoSyncStatus('Не вдалося перевірити сесію');}
    nintendoConnectBtn.disabled=false;
    return;
  }
  setNintendoSyncStatus('Очікуємо вхід у вікні Nintendo…');
  nintendoConnectBtn.disabled=true;
  try{
    const result=await window.launcher.openNintendoAuth();
    if(result?.action==='opened'||result?.action==='already_open'){
      localStorage.setItem(profileStorageKey('gv-nintendo-auth-started'),String(Date.now()));
      nintendoConnectBtn.textContent='Я увійшов — перевірити';
      nintendoConnectBtn.dataset.checking='1';
      setTimeout(()=>{nintendoConnectBtn.disabled=false;},2500);
    }else{setNintendoSyncStatus('Не вдалося відкрити авторизацію');nintendoConnectBtn.disabled=false;}
  }catch(error){console.error('[Nintendo] Auth window failed:',error);setNintendoSyncStatus('Не вдалося відкрити авторизацію');nintendoConnectBtn.disabled=false;}
});
document.getElementById('nintendo-callback-btn')?.addEventListener('click',async()=>{
  const input=document.getElementById('nintendo-callback-input');const value=input?.value.trim();
  if(!value){setNintendoSyncStatus('Встав URL callback Nintendo');return;}
  setNintendoSyncStatus('Завершуємо авторизацію…');
  try{const result=await window.launcher.completeNintendoAuth(value);if(result?.connected){nintendoAuthRequired=false;nintendoProfileReady=true;setNintendoSyncStatus('Nintendo Account авторизовано',true);nintendoConnectBtn.textContent='Завантажити play activity';nintendoConnectBtn.dataset.checking='2';startNintendoAutoSync();}else setNintendoSyncStatus(`Помилка Nintendo: ${result?.error||'невідома помилка'}`);}catch(error){setNintendoSyncStatus('Не вдалося завершити авторизацію');console.error('[Nintendo] Callback failed:',error);}
});
window.launcher?.onNintendoAuthComplete?.(status=>{
  if(status?.connected){nintendoAuthRequired=false;nintendoProfileReady=true;setNintendoSyncStatus('Nintendo Account авторизовано',true);nintendoConnectBtn.textContent='Завантажити play activity';nintendoConnectBtn.dataset.checking='2';nintendoConnectBtn.disabled=false;startNintendoAutoSync();}
  else {if(nintendoAuthRequired)requireNintendoReconnect();else setNintendoSyncStatus(`Помилка Nintendo: ${status?.error||'авторизація не завершилась'}`);nintendoConnectBtn.disabled=false;}
});
Promise.resolve(null).then(status=>{
  if(status?.connected){setNintendoSyncStatus('Nintendo Account авторизовано',true);nintendoConnectBtn.textContent='Завантажити play activity';nintendoConnectBtn.dataset.checking='2';startNintendoAutoSync();}
}).catch(()=>{});
document.querySelectorAll('.main-tab').forEach(btn=>{btn.onclick=()=>setMainPage(btn.dataset.page);});
function setSettingsTab(tab){return settingsUi.setTab(tab);}
function openSettings(){loadMonitorSettings();loadN3dsSettings();renderIgnoredSteamApps();return settingsUi.open();}
// MONITOR SWITCH: settings for playing the Switch on the monitor's HDMI input.
let monitorList=[];
async function loadMonitorSettings(){
  const status=document.getElementById('monitor-status');
  if(!window.launcher?.listMonitors){document.getElementById('monitor-settings')?.setAttribute('hidden','');return;}
  status.textContent=t('Перевіряю монітори…');
  const result=await window.launcher.listMonitors();
  monitorList=Array.isArray(result?.monitors)?result.monitors:[];
  const config=result?.config||{};
  const pick=document.getElementById('monitor-pick');
  pick.replaceChildren(...monitorList.map(monitor=>{const option=document.createElement('option');option.value=monitor.id;option.disabled=!monitor.ddc;option.textContent=`${monitor.name}${monitor.primary?` (${t('основний')})`:''} · ${monitor.ddc?`${t('зараз')} ${monitor.inputName||'?'}`:t('без DDC/CI')}`;return option;}));
  const chosen=monitorList.find(monitor=>monitor.id===config.monitorId&&monitor.ddc)||monitorList.find(monitor=>monitor.ddc&&monitor.name===config.monitorName)||monitorList.find(monitor=>monitor.ddc&&monitor.primary)||monitorList.find(monitor=>monitor.ddc);
  if(chosen)pick.value=chosen.id;
  fillMonitorInputs(config.consoleInput);
  status.textContent=!result?.ok?t('Не вдалося прочитати монітори.'):!chosen?t('Жоден монітор не відповідає по DDC/CI. Увімкни DDC/CI у меню монітора й натисни «Перевірити монітори».'):'';
  updateMonitorButtons(config);
  if(chosen&&chosen.id!==config.monitorId)saveMonitorSettings();
}
function fillMonitorInputs(selected){
  const monitor=monitorList.find(item=>item.id===document.getElementById('monitor-pick').value);
  // The monitor's own list when it reports one, otherwise the usual inputs.
  const options=monitor?.options?.length?monitor.options:[[0x11,'HDMI 1'],[0x12,'HDMI 2'],[0x0F,'DisplayPort 1'],[0x10,'DisplayPort 2'],[0x1B,'USB-C']].map(([value,name])=>({value,name}));
  const select=document.getElementById('monitor-console-input');
  select.replaceChildren(...options.filter(option=>option.value!==monitor?.input||option.value===selected).map(option=>{const item=document.createElement('option');item.value=String(option.value);item.textContent=option.name;return item;}));
  const preferred=[selected,0x11,0x12].find(value=>[...select.options].some(option=>Number(option.value)===value));
  if(preferred)select.value=String(preferred);
}
function updateMonitorButtons(config){
  const hasMonitor=Boolean(document.getElementById('monitor-pick').value);
  document.getElementById('monitor-to-console').disabled=!hasMonitor;
  document.getElementById('monitor-to-pc').disabled=!hasMonitor;
}
function saveMonitorSettings(){
  const pick=document.getElementById('monitor-pick');
  return window.launcher?.saveMonitorConfig?.({monitorId:pick.value||null,monitorName:monitorList.find(monitor=>monitor.id===pick.value)?.name||'',consoleInput:Number(document.getElementById('monitor-console-input').value)||0x11}).then(config=>{updateMonitorButtons(config);return config;});
}
async function switchMonitorFromSettings(toConsole){
  const status=document.getElementById('monitor-status');
  if(!document.getElementById('monitor-pick').value){status.textContent=t('Спершу вибери монітор.');return;}
  await saveMonitorSettings();
  status.textContent=t('Перемикаю монітор…');
  const result=await window.launcher.switchMonitor(toConsole);
  const messages={refused:'Монітор не прийняв команду. Перевір DDC/CI і вибраний вхід.','monitor-missing':'Вибраний монітор не знайдено — натисни «Перевірити монітори».','no-ddc':'Жоден монітор не відповідає по DDC/CI. Увімкни DDC/CI у меню монітора й натисни «Перевірити монітори».','no-pc-input':'Невідомо, на якому вході ПК: спершу перемкни на Switch із лаунчера.','not-configured':'Спершу вибери монітор.'};
  status.textContent=result?.ok?`${t('Монітор перемкнено:')} ${result.input}`:t(messages[result?.code]||'Не вдалося перемкнути монітор.');
  if(result?.ok&&!toConsole)loadMonitorSettings();
}
document.getElementById('monitor-pick').addEventListener('change',()=>{fillMonitorInputs();saveMonitorSettings();});
// The Switch / PC button in the header, the same as 🎮 in the mini-tab: it
// flips the monitor whichever way it is now. It shows where a click goes.
var monitorState={mode:null,busy:false};
const MONITOR_ERRORS={refused:'Монітор не прийняв команду. Перевір DDC/CI і вибраний вхід.','monitor-missing':'Вибраний монітор не знайдено — натисни «Перевірити монітори».','no-pc-input':'Невідомо, на якому вході ПК: спершу перемкни на Switch із лаунчера.',busy:'Монітор ще перемикається…'};
function renderMonitorButton(){
  const button=document.getElementById('monitor-btn');if(!button)return;
  if(!window.launcher?.openSwitchView||window.launcher.platform!=='win32'){button.hidden=true;return;}
  button.hidden=false;
  const onConsole=monitorState.mode==='console';
  // The Ukrainian source goes to translateDom's cache too, or its next pass
  // would put back the first label it saw.
  const source=onConsole?'Монітор → ПК':monitorState.mode==='pc'?'Монітор → Switch':'Налаштувати Switch на моніторі';
  const label=t(source);
  staticAttributeSources.set(button,{title:source,'aria-label':source,'data-tooltip':source});
  document.getElementById('monitor-btn-label').textContent=onConsole?t('ПК'):'Switch';
  button.title=label;button.setAttribute('aria-label',label);button.dataset.tooltip=label;
  button.classList.toggle('on-console',onConsole);
  button.classList.toggle('busy',Boolean(monitorState.busy));
  button.setAttribute('aria-busy',String(Boolean(monitorState.busy)));
}
document.getElementById('monitor-btn')?.addEventListener('click',async()=>{
  if(monitorState.busy)return;
  monitorState={...monitorState,busy:true};renderMonitorButton();
  const result=await window.launcher.openSwitchView().catch(()=>null);
  monitorState={...monitorState,busy:false};renderMonitorButton();
  if(result&&!result.ok&&result.code!=='not-configured')showMonitorToast(t(MONITOR_ERRORS[result.code]||'Не вдалося перемкнути монітор.'));
});
function showMonitorToast(text){
  document.getElementById('monitor-toast')?.remove();
  const toast=document.createElement('div');toast.id='monitor-toast';toast.setAttribute('role','status');toast.style.cssText='position:fixed;right:22px;bottom:22px;z-index:500;background:var(--bg2);border:1px solid var(--coral);border-radius:10px;padding:13px 16px;box-shadow:0 12px 35px rgba(0,0,0,.45);color:var(--text);font-size:13px;max-width:360px';
  toast.textContent=text;document.body.append(toast);setTimeout(()=>toast.remove(),5000);
}
// Show or hide the mini-tab; the main process keeps the choice across restarts.
const miniTabToggle=document.getElementById('mini-tab-toggle');
if(miniTabToggle&&window.launcher?.setMiniBarHidden){
  window.launcher.isMiniBarHidden?.().then(hidden=>{miniTabToggle.checked=!hidden;}).catch(()=>{});
  window.launcher.onMiniBarHidden?.(hidden=>{miniTabToggle.checked=!hidden;});
  miniTabToggle.addEventListener('change',()=>window.launcher.setMiniBarHidden(!miniTabToggle.checked));
}else miniTabToggle?.closest('.settings-data-row')?.setAttribute('hidden','');
window.launcher?.onMonitorState?.(state=>{monitorState={mode:state?.mode||null,busy:Boolean(state?.busy)};renderMonitorButton();});
window.launcher?.getMonitorState?.().then(state=>{monitorState={mode:state?.mode||null,busy:Boolean(state?.busy)};renderMonitorButton();}).catch(()=>{});
renderMonitorButton();
document.getElementById('monitor-console-input').addEventListener('change',saveMonitorSettings);
document.getElementById('monitor-refresh').onclick=()=>loadMonitorSettings();
document.getElementById('monitor-to-console').onclick=()=>switchMonitorFromSettings(true);
document.getElementById('monitor-to-pc').onclick=()=>switchMonitorFromSettings(false);
window.launcher?.onOpenSwitchSettings?.(()=>{openSettings();setSettingsTab('general');requestAnimationFrame(()=>{document.getElementById('switch-settings-title')?.scrollIntoView({block:'start'});document.getElementById('monitor-pick')?.focus({preventScroll:true});});});
document.getElementById('settings-btn').onclick=openSettings;
document.getElementById('settings-close').onclick=()=>settingsUi.close();
document.querySelectorAll('.settings-tab').forEach(button=>{button.onclick=()=>setSettingsTab(button.dataset.settingsTab);button.addEventListener('keydown',settingsUi.onTabKeydown);});
async function openSteamImport(source){
  const owner=currentUser?.uid;
  importModalUi.hideSettings();
  const {modal,list,add}=importModalUi.showSteam();
  modal.querySelector('button:not([disabled])')?.focus({preventScroll:true});
  try{
    const existing=new Set(games.map(g=>Number(g.steamAppId)));
    if(source==='profile'){
      if(!currentUser)throw new Error('Спочатку увійди в PRG Account.');
      const profile=document.getElementById('steam-profile-url').value.trim();
      const token=await currentUser.getIdToken();
      const result=await window.launcher.getSteamProfileLibrary(profile,token);if(owner!==currentUser?.uid)return;
      if(result.error)throw new Error(steamUtils.importErrorMessage(result.error));
      localStorage.setItem(profileStorageKey('gv-steam-profile-url'),profile);updateSteamProfileUI();
      await showBacklogImport(result.games.map(g=>g.appId),existing,new Set(),result.games);
    }else if(source==='installed'){
      const result=await window.launcher.getSteamImportGames();if(owner!==currentUser?.uid)return;
      await showBacklogImport(result.games.map(g=>g.appId),existing,new Set(),result.games);
    }else{
      const result=await window.launcher.getSteamCollection('BACKLOG');if(owner!==currentUser?.uid)return;
      await showBacklogImport(result.appIds||[],existing);
    }
    if(owner!==currentUser?.uid)return;
    document.getElementById('backlog-import-title').textContent=source==='profile'?`Бібліотека Steam · ${backlogImportGames.length} ігор`:source==='installed'?'Встановлені Steam-ігри на цьому ПК':'Ігри з колекції BACKLOG';
    setBacklogImportSelection(false);
    if(!backlogImportGames.length)list.textContent='Ігор не знайдено. Перевір Steam на цьому ПК або обери інше джерело імпорту.';
  }catch(error){if(owner===currentUser?.uid){list.textContent=error.message||'Не вдалося прочитати Steam.';add.disabled=true;}}
}
function showSteamOnboarding(){if(!currentUser||!syncActive)return;document.getElementById('steam-onboarding-modal').classList.remove('hidden');document.getElementById('steam-onboarding-url').focus();}
let backloggdImportGames=[];
function mapBackloggdStatus(value){const status=String(value||'').toLocaleLowerCase();if(/wish|want|shelf|abandon|dropped|retired/.test(status))return null;if(/playing|currently|progress/.test(status))return 'Playing';if(/played|finish|complete|done|beat/.test(status))return 'Completed';if(/backlog|plan|queue|unplayed/.test(status))return 'Backlog';return 'Backlog';}
function backloggdCoverUrl(value){const cover=String(value||'').trim();if(!cover)return '';if(cover.startsWith('//'))return `https:${cover}`;if(cover.startsWith('/'))return `https://backloggd.com${cover}`;return cover;}
function updateBackloggdImportButton(){const selected=[...document.querySelectorAll('#backloggd-import-list .backloggd-import-row input:not(:disabled):checked')].length;const button=document.getElementById('backloggd-import-add');button.disabled=!selected;button.textContent=`${t('Додати вибрані')} (${selected})`;}
function filterBackloggdImport(){const query=document.getElementById('backloggd-import-search').value.trim().toLocaleLowerCase();const rows=[...document.querySelectorAll('#backloggd-import-list .backloggd-import-row')];let shown=0;rows.forEach(row=>{const match=!query||row.dataset.search.includes(query);row.classList.toggle('filtered-out',!match);if(match)shown++;});document.getElementById('backloggd-import-match').textContent=rows.length?`${t('Показано')} ${shown} ${t('з')} ${rows.length}`:'';}
function setBackloggdImportSelection(checked){document.querySelectorAll('#backloggd-import-list .backloggd-import-row:not(.filtered-out) input:not(:disabled)').forEach(input=>{input.checked=checked;});updateBackloggdImportButton();}
function renderBackloggdImportRows(){const list=document.getElementById('backloggd-import-list');list.innerHTML='';const existingTitles=new Set(games.map(game=>normalizeBackloggdTitle(game.title)));const existingIds=new Set(games.map(game=>String(game.backloggdGameId||'')).filter(Boolean));backloggdImportGames.forEach((game,index)=>{const mapped=mapBackloggdStatus(game.status);if(!mapped)return;const exists=existingIds.has(String(game.id||''))||existingTitles.has(normalizeBackloggdTitle(game.title));const row=document.createElement('div');row.className=`backloggd-import-row${exists?' already-added':''}`;row.dataset.search=[game.title,game.platform,game.status].filter(Boolean).join(' ').toLocaleLowerCase();const cover=document.createElement('img');cover.className='backloggd-import-cover';cover.alt='';cover.loading='lazy';cover.src=backloggdCoverUrl(game.cover);cover.onerror=()=>{cover.style.visibility='hidden';};const check=document.createElement('input');check.className='backloggd-import-check';check.type='checkbox';check.setAttribute('aria-label',`${t('Обрати гру')}: ${game.title}`);check.checked=!exists;check.dataset.index=String(index);check.dataset.existing=exists?'1':'0';const info=document.createElement('div');info.className='backloggd-import-info';const name=document.createElement('div');name.className='backloggd-import-name';name.textContent=game.title;const meta=document.createElement('div');meta.className='backloggd-import-meta';const metaParts=[game.status||'Backlog',game.platform].filter(Boolean);if(Number.isFinite(Number(game.rating)))metaParts.push(`${Number(game.rating).toFixed(1)} / 5`);meta.textContent=metaParts.join(' · ');info.append(name,meta);if(exists){const existing=document.createElement('div');existing.className='backloggd-import-existing';existing.textContent=`${t('Вже є у лаунчері')} · RAWG можна оновити`;info.append(existing);}const select=document.createElement('select');select.className='form-select';select.disabled=false;select.innerHTML='<option value="Backlog">Backlog</option><option value="Playing">Playing</option><option value="Completed">Completed</option>';select.value=mapped;row.append(cover,check,info,select);row.addEventListener('click',event=>{if(event.target.closest('select,input'))return;check.checked=!check.checked;updateBackloggdImportButton();});check.addEventListener('change',updateBackloggdImportButton);list.appendChild(row);});if(!list.children.length)list.innerHTML=`<div class="sr-msg">${t('Ігор не знайдено')}</div>`;filterBackloggdImport();updateBackloggdImportButton();translateDom(list);}
async function openBackloggdImport(){if(guestBlock())return;importModalUi.showBackloggd();}
async function loadBackloggdImport(){if(guestBlock())return;const urlInput=document.getElementById('backloggd-import-url');const status=document.getElementById('backloggd-import-status');const loadButton=document.getElementById('backloggd-import-load');const list=document.getElementById('backloggd-import-list');const url=urlInput.value.trim();if(!url){status.textContent='Встав посилання на публічний профіль Backloggd.';urlInput.focus();return;}loadButton.disabled=true;status.textContent='Завантажуємо публічний профіль Backloggd…';list.innerHTML='<div class="sr-msg">Читаємо ігри…</div>';try{const result=await window.launcher.importBackloggdProfile(url);if(!result?.ok)throw new Error(result?.error||'Не вдалося прочитати Backloggd.');backloggdImportGames=Array.isArray(result.games)?result.games:[];document.getElementById('backloggd-profile-url').value=url;localStorage.setItem(profileStorageKey('gv-backloggd-profile-url'),url);const skipped=backloggdImportGames.filter(game=>!mapBackloggdStatus(game.status)).length;status.textContent=`${result.username}: ${backloggdImportGames.length} ігор${skipped?` · пропущено ${skipped} Wishlist/інших`:''}`;document.getElementById('backloggd-import-title').textContent=`Backloggd · ${result.username}`;renderBackloggdImportRows();}catch(error){backloggdImportGames=[];status.textContent=error.message||'Не вдалося прочитати Backloggd.';const message=document.createElement('div');message.className='sr-msg';message.textContent=status.textContent;list.replaceChildren(message);document.getElementById('backloggd-import-add').disabled=true;}finally{loadButton.disabled=false;translateDom(document.getElementById('backloggd-import-modal'));}}
document.getElementById('backloggd-import-open').onclick=openBackloggdImport;
document.getElementById('backloggd-refresh-covers').onclick=async()=>{if(guestBlock())return;const button=document.getElementById('backloggd-refresh-covers');const targets=games.filter(game=>game.backloggdGameId);if(!targets.length){button.textContent=t('Немає Backloggd-ігор');setTimeout(()=>button.textContent=t('Оновити RAWG-обкладинки'),1800);return;}button.disabled=true;button.textContent=t('Оновлюємо…');const updated=await enrichBackloggdCovers(targets);button.disabled=false;button.textContent=`RAWG: ${updated}/${targets.length}`;setTimeout(()=>button.textContent=t('Оновити RAWG-обкладинки'),2200);};
document.getElementById('refresh-hltb-all-btn')?.addEventListener('click',refreshAllHltb);
document.getElementById('refresh-covers-all-btn')?.addEventListener('click',refreshAllRawgCovers);
document.getElementById('metadata-conflict-close')?.addEventListener('click',closeMetadataConflictModal);
document.getElementById('metadata-conflict-close-bottom')?.addEventListener('click',closeMetadataConflictModal);
document.getElementById('backloggd-import-load').onclick=loadBackloggdImport;
document.getElementById('backloggd-import-load').addEventListener('click',()=>setTimeout(()=>enrichBackloggdPreviewCovers(),900));
document.getElementById('backloggd-import-url').addEventListener('keydown',event=>{if(event.key==='Enter')loadBackloggdImport();});
document.getElementById('backloggd-import-search').addEventListener('input',filterBackloggdImport);
document.getElementById('backloggd-import-select-all').onclick=()=>setBackloggdImportSelection(true);
document.getElementById('backloggd-import-clear-all').onclick=()=>setBackloggdImportSelection(false);
document.getElementById('backloggd-import-skip').onclick=()=>document.getElementById('backloggd-import-modal').classList.add('hidden');
async function enrichBackloggdPreviewCovers(){const rows=[...document.querySelectorAll('#backloggd-import-list .backloggd-import-row')];for(const row of rows){const source=backloggdImportGames[Number(row.querySelector('.backloggd-import-check')?.dataset.index)];if(!source?.title||source.rawgCover)continue;try{const data=await searchRAWG(source.title);const match=bestRawgMatch(source.title,data?.results);if(match?.background_image){source.rawgCover=match.background_image;const image=row.querySelector('.backloggd-import-cover');if(image)image.src=match.background_image;}await new Promise(resolve=>setTimeout(resolve,180));}catch{}}}
function mergeGameRecord(primary,duplicate){if(!primary||!duplicate||primary===duplicate)return primary;ensureGameSources(primary);ensureGameSources(duplicate);(duplicate.sources||[]).forEach(source=>addGameSource(primary,source));primary.platforms=[...new Set([...(primary.platforms||[]),...(duplicate.platforms||[]),primary.platform,duplicate.platform].filter(Boolean))];if(!primary.steamAppId&&duplicate.steamAppId)primary.steamAppId=duplicate.steamAppId;const separateEditions=nintendoUtils.mergeNintendoEditions(primary,duplicate);if(!primary.nintendoTitleId&&duplicate.nintendoTitleId)primary.nintendoTitleId=duplicate.nintendoTitleId;if(primary.steamLastSeenMinutes==null&&duplicate.steamLastSeenMinutes!=null)primary.steamLastSeenMinutes=duplicate.steamLastSeenMinutes;if(primary.nintendoLastSeenMinutes==null&&duplicate.nintendoLastSeenMinutes!=null)primary.nintendoLastSeenMinutes=duplicate.nintendoLastSeenMinutes;if(!primary.backloggdGameId&&duplicate.backloggdGameId){primary.backloggdGameId=duplicate.backloggdGameId;primary.backloggdUrl=duplicate.backloggdUrl;primary.backloggdCover=duplicate.backloggdCover;}if((duplicate.rawgId&&!primary.rawgId)||(!primary.cover&&duplicate.cover)) {primary.cover=duplicate.cover;primary.rawgId=duplicate.rawgId||primary.rawgId;}if(!primary.rating&&duplicate.rating)primary.rating=duplicate.rating;if(primary.status==='Backlog'&&duplicate.status&&duplicate.status!=='Backlog')primary.status=duplicate.status;primary.playtime=separateEditions?Number(primary.playtime||0)+Number(duplicate.playtime||0):Math.max(Number(primary.playtime||0),Number(duplicate.playtime||0));primary.lastPlayed=Math.max(Number(primary.lastPlayed||0),Number(duplicate.lastPlayed||0))||null;const sessions=[...(primary.sessions||[]),...(duplicate.sessions||[])];const sessionKeys=new Set();primary.sessions=sessions.filter(session=>{const key=`${session.start||0}:${session.end||0}:${session.source||''}`;if(sessionKeys.has(key))return false;sessionKeys.add(key);return true;}).sort((a,b)=>(a.start||0)-(b.start||0));const history=[...(primary.history||[]),...(duplicate.history||[])];const historyKeys=new Set();primary.history=history.filter(event=>{const key=event.id||`${event.kind}:${event.at}:${event.source||''}`;if(historyKeys.has(key))return false;historyKeys.add(key);return true;}).sort((a,b)=>(a.at||0)-(b.at||0));if(!primary.review?.markdown&&duplicate.review?.markdown)primary.review={...duplicate.review};else if(primary.review?.markdown&&duplicate.review?.markdown&&primary.review.markdown!==duplicate.review.markdown)primary.review={markdown:`${primary.review.markdown}\n\n---\n\n${duplicate.review.markdown}`,public:false,updatedAt:Date.now()};return primary;}
function restoreLastMerge(){try{const raw=localStorage.getItem(profileStorageKey('gv-last-merge-backup'));if(!raw)return false;const restored=JSON.parse(raw);if(!Array.isArray(restored))return false;games=restored;localStorage.removeItem(profileStorageKey('gv-last-merge-backup'));skipMergeOnce=true;save();pushToFb();buildFilterBar();renderGrid();updateStats();const undo=document.getElementById('undo-merge-btn');if(undo)undo.disabled=true;return true;}catch(error){console.warn('[Merge] Could not restore backup',error);return false;}}
function getDuplicateGroups(){const groups=new Map();games.forEach(game=>{const key=normalizeBackloggdTitle(game.title);if(!key)return;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(game);});return [...groups.values()].filter(group=>group.length>1);}
function mergeDuplicateGroup(group){if(!Array.isArray(group)||group.length<2)return;localStorage.setItem(profileStorageKey('gv-last-merge-backup'),JSON.stringify(games));const primary=group[0];group.slice(1).forEach(duplicate=>{addGameHistory(primary,'merge',{title:duplicate.title},'library');preserveManualMergeFields(primary,duplicate);mergeGameRecord(primary,duplicate);games=games.filter(game=>game!==duplicate);});save();pushToFb();buildFilterBar();renderGrid();updateStats();const undo=document.getElementById('undo-merge-btn');if(undo)undo.disabled=false;renderDuplicateGroups();}
function renderDuplicateGroups(suggestedGameId=null){
  const list=document.getElementById('duplicate-list'),summary=document.getElementById('duplicate-summary');
  if(!list||!summary)return;
  const allGroups=getDuplicateGroups();
  const groups=suggestedGameId?allGroups.filter(group=>group.some(game=>game.id===suggestedGameId)):allGroups;
  summary.textContent=suggestedGameId&&groups.length?t('Схоже, ця гра вже є в бібліотеці. Об’єднати картки чи залишити окремо?'):groups.length?`${t('Знайдено груп дублікатів')}: ${groups.length}. ${t('Перша картка в групі буде основною.')}`:t('Дублікатів не знайдено');
  list.replaceChildren();
  if(!groups.length){const empty=document.createElement('div');empty.className='empty-state';empty.style.padding='2rem';empty.textContent=t('Дублікатів не знайдено');list.appendChild(empty);return;}
  groups.forEach(group=>{
    const ordered=suggestedGameId?[...group.filter(game=>game.id!==suggestedGameId),...group.filter(game=>game.id===suggestedGameId)]:group;
    const card=document.createElement('div');card.className='duplicate-group';
    const title=document.createElement('div');title.className='duplicate-group-title';title.textContent=ordered[0].title;card.appendChild(title);
    ordered.forEach((game,gameIndex)=>{const row=document.createElement('div');row.className='duplicate-game-row';const info=document.createElement('div');const name=document.createElement('div');name.textContent=`${gameIndex===0?t('Основна: '):''}${game.title}`;const meta=document.createElement('div');meta.className='duplicate-game-meta';meta.textContent=[game.platform,...(game.sources||[]).map(source=>sourceDisplayName(source)),`${(game.sessions||[]).length} ${t('сесій')}`].filter(Boolean).join(' · ');info.append(name,meta);row.appendChild(info);card.appendChild(row);});
    const merge=document.createElement('button');merge.type='button';merge.className='btn btn-primary btn-sm';merge.textContent=t('Об’єднати');merge.onclick=()=>mergeDuplicateGroup(ordered);card.appendChild(merge);list.appendChild(card);
  });
  if(suggestedGameId){const keep=document.createElement('button');keep.type='button';keep.className='btn btn-ghost btn-sm';keep.textContent=t('Залишити окремо');keep.onclick=()=>document.getElementById('duplicate-modal')?.classList.add('hidden');list.appendChild(keep);}
}
function openDuplicateCenter(suggestedGameId=null){document.getElementById('settings-modal')?.classList.add('hidden');document.getElementById('duplicate-modal')?.classList.remove('hidden');renderDuplicateGroups(suggestedGameId);document.querySelector('#duplicate-list button')?.focus({preventScroll:true});}
function ensureGameSources(game){if(!game)return[];if(!Array.isArray(game.sources))game.sources=[];if(game.steamAppId&&!game.sources.some(source=>source.type==='steam'))game.sources.push({type:'steam',id:String(game.steamAppId),platform:'PC'});if(game.nintendoTitleId&&!game.sources.some(source=>source.type==='nintendo'))game.sources.push({type:'nintendo',id:String(game.nintendoTitleId),platform:game.platform?.startsWith('Nintendo')?game.platform:'Nintendo Switch'});if(game.gogGameId&&!game.sources.some(source=>source.type==='gog'))game.sources.push({type:'gog',id:String(game.gogGameId),platform:'PC'});if(!Array.isArray(game.platforms))game.platforms=game.platform?[game.platform]:[];return game.sources;}
function addGameSource(game,source){if(!game||!source?.type)return;const sources=ensureGameSources(game);if(!sources.some(item=>item.type===source.type&&String(item.id||'')===String(source.id||'')))sources.push(source);if(source.platform&&!game.platforms.includes(source.platform))game.platforms.push(source.platform);}
function bestRawgMatch(title,results){return rawgUtils.bestRawgMatch(title,results);}
async function enrichBackloggdCovers(targets){const unique=[...new Set(targets||[])].filter(game=>game?.title);let updated=0;for(const game of unique){try{const data=await searchRAWG(game.title);const match=bestRawgMatch(game.title,data?.results);if(match?.background_image){game.cover=match.background_image;game.rawgId=match.id;updated++;}else if(!game.cover&&game.backloggdCover)game.cover=game.backloggdCover;await new Promise(resolve=>setTimeout(resolve,180));}catch{if(!game.cover&&game.backloggdCover)game.cover=game.backloggdCover;}}if(updated){save();pushToFb();renderGrid();updateStats();}return updated;}
let metadataRefreshBusy=false;
let metadataConflicts=[];
function setMetadataRefreshLog(lines){const el=document.getElementById('metadata-refresh-log');if(el)el.textContent=Array.isArray(lines)?lines.join('\n'):String(lines||'');}
function setMetadataRefreshButtons(disabled){['refresh-hltb-all-btn','refresh-covers-all-btn'].forEach(id=>{const button=document.getElementById(id);if(button)button.disabled=disabled;});}
function metadataConflictLabel(conflict){return `${conflict.source} · ${conflict.game.title} — ${conflict.reason}${conflict.candidates?.length?` [${conflict.candidates.slice(0,3).map(item=>item.title||item.name).join(' | ')}]`:''}`;}
function renderMetadataConflicts(){
  const list=document.getElementById('metadata-conflict-list');const summary=document.getElementById('metadata-conflict-summary');if(!list||!summary)return;
  summary.textContent=metadataConflicts.length?`${metadataConflicts.length} конфліктів очікують твого вибору.`:'Конфлікти опрацьовано.';list.innerHTML='';
  metadataConflicts.forEach((conflict,index)=>{const card=document.createElement('div');card.className='duplicate-group';const title=document.createElement('div');title.className='duplicate-group-title';title.textContent=`${conflict.source} · ${conflict.game.title}`;card.appendChild(title);const reason=document.createElement('div');reason.className='duplicate-game-meta';reason.textContent=conflict.reason;card.appendChild(reason);if(conflict.source==='HLTB'){const urlRow=document.createElement('div');urlRow.className='hltb-search-row';const input=document.createElement('input');input.className='form-input';input.type='url';input.placeholder='https://howlongtobeat.com/game/…';input.value=conflict.url||'';const fetchButton=document.createElement('button');fetchButton.type='button';fetchButton.className='btn btn-ghost btn-sm';fetchButton.textContent='Підтягнути з URL';fetchButton.onclick=async()=>{const url=input.value.trim();if(!url)return;fetchButton.disabled=true;const result=await window.launcher?.fetchHltbGame?.(url);fetchButton.disabled=false;if(!result?.ok||!result.result){reason.textContent='Не вдалося прочитати цю HLTB-сторінку.';return;}const candidate=result.result,matchedTitle=/^HLTB game #\d+$/i.test(String(candidate.title||''))?conflict.game.title:candidate.title,hidden=Boolean(conflict.game.hltb?.hidden),now=Date.now();conflict.game.hltb={id:candidate.id,title:matchedTitle,year:candidate.year||null,mainStoryMinutes:candidate.mainStoryMinutes||null,mainExtraMinutes:candidate.mainExtraMinutes||null,completionistMinutes:candidate.completionistMinutes||null,allStylesMinutes:candidate.allStylesMinutes||null,sourceUrl:candidate.sourceUrl||url,checkedAt:now,fetchedAt:now,manualMatch:true,hidden};addGameHistory(conflict.game,'hltb',matchedTitle,'HowLongToBeat');metadataConflicts.splice(index,1);save();pushToFb();renderGrid();updateStats();renderMetadataConflicts();};urlRow.append(input,fetchButton);card.appendChild(urlRow);}if(conflict.candidates?.length){conflict.candidates.slice(0,5).forEach(candidate=>{const button=document.createElement('button');button.type='button';button.className='btn btn-ghost btn-sm';button.style.margin='6px 6px 0 0';button.textContent=`${candidate.title||candidate.name}${candidate.year?` · ${candidate.year}`:''}`;button.onclick=()=>{if(conflict.source==='HLTB'){const hidden=Boolean(conflict.game.hltb?.hidden),now=Date.now(),matchedTitle=/^HLTB game #\d+$/i.test(String(candidate.title||''))?conflict.game.title:candidate.title;conflict.game.hltb={id:candidate.id,title:matchedTitle,year:candidate.year||null,mainStoryMinutes:candidate.mainStoryMinutes||null,mainExtraMinutes:candidate.mainExtraMinutes||null,completionistMinutes:candidate.completionistMinutes||null,allStylesMinutes:candidate.allStylesMinutes||null,sourceUrl:candidate.sourceUrl,checkedAt:now,fetchedAt:now,manualMatch:true,hidden};addGameHistory(conflict.game,'hltb',matchedTitle,'HowLongToBeat');}else{conflict.game.cover=candidate.background_image;conflict.game.rawgId=candidate.id;}metadataConflicts.splice(index,1);save();pushToFb();renderGrid();updateStats();renderMetadataConflicts();};card.appendChild(button);});}else{const skip=document.createElement('button');skip.type='button';skip.className='btn btn-ghost btn-sm';skip.textContent='Залишити без змін';skip.onclick=()=>{metadataConflicts.splice(index,1);renderMetadataConflicts();};card.appendChild(skip);}list.appendChild(card);});translateDom(list);
}
function openMetadataConflictModal(){renderMetadataConflicts();document.getElementById('metadata-conflict-modal')?.classList.remove('hidden');}
function closeMetadataConflictModal(){document.getElementById('metadata-conflict-modal')?.classList.add('hidden');}
function rawgMatchScore(title,item){return rawgUtils.rawgMatchScore(title,item);}
async function refreshAllHltb(){
  if(metadataRefreshBusy||guestBlock())return;
  const targets=games.filter(game=>String(game.title||'').trim());if(!targets.length)return;
  metadataRefreshBusy=true;metadataConflicts=[];setMetadataRefreshButtons(true);const conflicts=[];let updated=0;setMetadataRefreshLog([`HLTB: 0 / ${targets.length}`]);
  for(let index=0;index<targets.length;index++){
    const game=targets[index];
    if(game.hltb?.id&&game.hltb?.manualMatch){updated++;setMetadataRefreshLog([`HLTB: ${index+1} / ${targets.length}`,`Оновлено: ${updated}`,`Конфлікти: ${conflicts.length}`,...(conflicts.length?['',...conflicts.map(metadataConflictLabel)]:[]) ]);continue;}
    try{
      const response=await window.launcher?.searchHltb?.(hltbSearchTitle(game.title));
      const candidates=Array.isArray(response?.results)?rankHltbCandidates(game,response.results):[];
      const exact=candidates.filter(candidate=>hltbTitleKey(candidate.title)===hltbTitleKey(game.title));
      if(response?.ok&&exact.length===1){const candidate=exact[0],hidden=Boolean(game.hltb?.hidden),now=Date.now();game.hltb={id:candidate.id,title:candidate.title,year:candidate.year||null,mainStoryMinutes:candidate.mainStoryMinutes||null,mainExtraMinutes:candidate.mainExtraMinutes||null,completionistMinutes:candidate.completionistMinutes||null,allStylesMinutes:candidate.allStylesMinutes||null,sourceUrl:candidate.sourceUrl,checkedAt:now,fetchedAt:now,manualMatch:false,hidden};addGameHistory(game,'hltb',candidate.title,'HowLongToBeat');updated++;}
      else conflicts.push({source:'HLTB',game,reason:response?.error==='NO_RESULTS'?'не знайдено':candidates.length>1?'потрібен ручний вибір':'помилка',candidates});
    }catch{conflicts.push({source:'HLTB',game,reason:'помилка',candidates:[]});}
    setMetadataRefreshLog([`HLTB: ${index+1} / ${targets.length}`,`Оновлено: ${updated}`,`Конфлікти: ${conflicts.length}`,...(conflicts.length?['',...conflicts.map(metadataConflictLabel)]:[]) ]);
  }
  if(updated){save();pushToFb();renderGrid();updateStats();}
  metadataConflicts=conflicts;metadataRefreshBusy=false;setMetadataRefreshButtons(false);if(metadataConflicts.length)openMetadataConflictModal();
}
async function refreshAllRawgCovers(){
  if(metadataRefreshBusy||guestBlock())return;
  const targets=games.filter(game=>String(game.title||'').trim());if(!targets.length)return;
  metadataRefreshBusy=true;metadataConflicts=[];setMetadataRefreshButtons(true);const conflicts=[];let updated=0;setMetadataRefreshLog([`RAWG: 0 / ${targets.length}`]);
  for(let index=0;index<targets.length;index++){
    const game=targets[index];
    if(game.rawgId&&game.cover){updated++;setMetadataRefreshLog([`RAWG: ${index+1} / ${targets.length}`,`Оновлено: ${updated}`,`Конфлікти: ${conflicts.length}`,...(conflicts.length?['',...conflicts.map(metadataConflictLabel)]:[]) ]);continue;}
    try{const data=await searchRAWG(game.title),match=bestRawgMatch(game.title,data?.results);if(match?.background_image&&rawgMatchScore(game.title,match)>=70){game.cover=match.background_image;game.rawgId=match.id;updated++;}else conflicts.push({source:'RAWG',game,reason:match?.name?`можливий збіг: ${match.name}`:'не знайдено',candidates:match?[match]:[]});}catch{conflicts.push({source:'RAWG',game,reason:'помилка',candidates:[]});}
    setMetadataRefreshLog([`RAWG: ${index+1} / ${targets.length}`,`Оновлено: ${updated}`,`Конфлікти: ${conflicts.length}`,...(conflicts.length?['',...conflicts.map(metadataConflictLabel)]:[]) ]);
    await new Promise(resolve=>setTimeout(resolve,180));
  }
  if(updated){save();pushToFb();renderGrid();updateStats();}
  metadataConflicts=conflicts;metadataRefreshBusy=false;setMetadataRefreshButtons(false);if(metadataConflicts.length)openMetadataConflictModal();
}
document.getElementById('backloggd-import-add').onclick=async()=>{if(guestBlock())return;const importRatings=document.getElementById('backloggd-import-ratings').checked;const importPlatforms=document.getElementById('backloggd-import-platforms').checked;let added=0,merged=0;const targets=[];document.querySelectorAll('#backloggd-import-list .backloggd-import-row').forEach(row=>{const checkbox=row.querySelector('input[type="checkbox"]');if(!checkbox?.checked||checkbox.disabled)return;const source=backloggdImportGames[Number(checkbox.dataset.index)];if(!source)return;const titleKey=normalizeBackloggdTitle(source.title);const existing=games.find(game=>String(game.backloggdGameId||'')===String(source.id||'')||normalizeBackloggdTitle(game.title)===titleKey);const selectedStatus=row.querySelector('select')?.value||mapBackloggdStatus(source.status)||'Backlog';const sourceRecord={type:'backloggd',id:source.id?String(source.id):null,url:source.href?backloggdCoverUrl(source.href):null,platform:source.platform||null};if(existing){addGameSource(existing,sourceRecord);existing.backloggdGameId=source.id||existing.backloggdGameId||null;existing.backloggdUrl=sourceRecord.url||existing.backloggdUrl||null;existing.backloggdLastImportedAt=Date.now();if(importRatings&&Number.isFinite(Number(source.rating)))existing.rating=Number(source.rating);if(existing.status!==selectedStatus){const previous=existing.status;existing.status=selectedStatus;addGameHistory(existing,'status',{from:previous,to:selectedStatus},'Backloggd');}addGameHistory(existing,'import',null,'Backloggd');targets.push(existing);merged++;return;}const now=Date.now();const created={id:uid(),title:source.title,status:selectedStatus,platform:importPlatforms&&source.platform?source.platform:'PC',platforms:importPlatforms&&source.platform?[source.platform]:['PC'],cover:null,backloggdCover:backloggdCoverUrl(source.cover)||null,notes:null,genres:[],tags:['Backloggd Import'],rating:importRatings&&Number.isFinite(Number(source.rating))?Number(source.rating):null,steamAppId:null,nintendoTitleId:null,backloggdGameId:source.id||null,backloggdUrl:sourceRecord.url,backloggdLastImportedAt:now,sources:[sourceRecord],playtime:0,sessions:[],lastPlayed:null,added:now};games.unshift(created);addGameHistory(created,'added',null,'Backloggd',now);targets.push(created);added++;});if(added||merged){save();pushToFb();buildFilterBar();renderGrid();updateStats();}const modal=document.getElementById('backloggd-import-modal');document.getElementById('backloggd-import-status').textContent=`Додано ${added}, об’єднано з наявними ${merged}. Підтягуємо RAWG-обкладинки…`;modal.classList.add('hidden');const updated=await enrichBackloggdCovers(targets);document.getElementById('backloggd-import-status').textContent=`RAWG-обкладинки оновлено: ${updated} з ${targets.length}`;};
document.getElementById('steam-onboarding-import').onclick=async()=>{const input=document.getElementById('steam-onboarding-url'),error=document.getElementById('steam-onboarding-error'),value=input.value.trim();if(!value){error.textContent='Встав посилання на Steam-профіль.';return;}document.getElementById('steam-profile-url').value=value;localStorage.setItem(profileStorageKey('gv-steam-profile-url'),value);updateSteamProfileUI();localStorage.setItem(profileStorageKey('gv-steam-onboarding-done-v1'),'1');document.getElementById('steam-onboarding-modal').classList.add('hidden');await openSteamImport('profile');};
document.getElementById('steam-onboarding-skip').onclick=()=>{localStorage.setItem(profileStorageKey('gv-steam-onboarding-done-v1'),'1');document.getElementById('steam-onboarding-modal').classList.add('hidden');};
document.getElementById('steam-onboarding-url').addEventListener('keydown',event=>{if(event.key==='Enter')document.getElementById('steam-onboarding-import').click();});
document.getElementById('steam-import-profile').onclick=()=>openSteamImport('profile');
document.getElementById('steam-import-installed').onclick=()=>openSteamImport('installed');
document.getElementById('steam-import-backlog').onclick=()=>openSteamImport('backlog');
document.getElementById('steam-disconnect-btn').onclick=()=>{
  const profile=currentUser&&localStorage.getItem(profileStorageKey('gv-steam-profile-url'));
  if(!profile)return;
  if(!confirm(t('Від’єднати Steam-профіль? Ігри вже додані до лаунчера залишаться.')))return;
  localStorage.removeItem(profileStorageKey('gv-steam-profile-url'));
  updateSteamProfileUI();
};
function applyTheme(theme){
  document.documentElement.dataset.theme=theme;
  queueMicrotask(updateMiniBar);
  localStorage.setItem('gv-theme',theme);
  document.querySelectorAll('.theme-choice').forEach(btn=>btn.classList.toggle('active',btn.dataset.themeChoice===theme));
}
function applyUiScale(value){
  const scale=['0.9','1','1.1','1.2'].includes(String(value))?String(value):'1';
  document.documentElement.style.zoom=scale;document.documentElement.style.setProperty('--app-scale',scale);localStorage.setItem('gv-ui-scale',scale);
  const select=document.getElementById('ui-scale-select');if(select)select.value=scale;
}
document.querySelectorAll('.theme-choice').forEach(btn=>btn.onclick=()=>applyTheme(btn.dataset.themeChoice));
document.getElementById('ui-scale-select').addEventListener('change',event=>applyUiScale(event.target.value));
document.getElementById('language-select').addEventListener('change',event=>applyLanguage(event.target.value));
applyTheme(localStorage.getItem('gv-theme')||'neon');
applyUiScale(localStorage.getItem('gv-ui-scale')||'1');
applyLanguage(currentLanguage);
const languageObserver=new MutationObserver(records=>{records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===Node.ELEMENT_NODE)translateDom(node);else if(node.nodeType===Node.TEXT_NODE)translateDom(node.parentElement);}));});
languageObserver.observe(document.body,{childList:true,subtree:true});
browserUi=createBrowserUi({
  api:window.launcher,t,getLanguage:()=>currentLanguage,getUser:()=>currentUser,getDb:()=>fbDb,fb:()=>window._fbImports,profileStorage,
  getGames:()=>games,getRunningGame:()=>activeGameId?getGame(activeGameId)||null:null,isDialogOpen:dialogOpen,setMainPage,
});
window.launcher?.onSteamStatus?.(status=>{
  steamStatusCache.set(String(status.appId),status);
  updateMiniBar();
  if(!steamDownloads.supported&&document.getElementById('page-downloads')?.classList.contains('active'))renderDownloadsPage();
  const current=getGame(steamSetupGameId);
  if(current&&String(current.steamAppId)===String(status.appId))refreshSteamSetup();
});
window.launcher?.onSteamDownloads?.(list=>{steamDownloads={supported:true,list:Array.isArray(list)?list:[]};if(document.getElementById('page-downloads')?.classList.contains('active'))renderDownloadsPage();});
window.launcher?.onSteamRunningApp?.(trackSteamSession);
window.launcher?.trackSteamApps?.(games.map(g=>g.steamAppId).filter(Boolean));
window.launcher?.getRunningAppId?.().then(trackSteamSession);
window.launcher?.onSteamCollection?.(collection=>syncSteamBacklog(collection));
window.launcher?.getSteamCollection?.('BACKLOG').then(syncSteamBacklog);
document.getElementById('steam-setup-back').onclick=closeSteamSetup;
document.getElementById('steam-launch-btn').onclick=async e=>{const game=getGame(steamSetupGameId);if(!game)return;try{if(e.currentTarget.dataset.action==='retry'){steamSetupSawDownload=false;steamSetupSteamHidden=false;e.currentTarget.disabled=true;e.currentTarget.dataset.action='';e.currentTarget.textContent='Очікуємо Steam…';await window.launcher.requestInstall(game.steamAppId);steamSetupInterval=setInterval(refreshSteamSetup,2000);await refreshSteamSetup();return;}const result=await window.launcher.launchGame(game.steamAppId);if(result?.action==='requested'){closeSteamSetup();}else alert(result?.message||'Не вдалося запустити гру через Steam.');}catch(error){console.error('[Steam] Launch failed:',error);alert('Не вдалося виконати дію через Steam.');}};
document.getElementById('backlog-import-search').addEventListener('input',filterBacklogImport);
document.getElementById('backlog-import-select-all').onclick=()=>setBacklogImportSelection(true,true);
document.getElementById('backlog-import-clear-all').onclick=()=>setBacklogImportSelection(false,true);
document.getElementById('backlog-import-skip').onclick=()=>document.getElementById('backlog-import-modal').classList.add('hidden');
function mergeSteamPlaytime(game,source,wasSteamLinked){return steamUtils.mergeSteamPlaytime(game,source,wasSteamLinked);}
document.getElementById('backlog-import-add').onclick=()=>{const rows=[...document.querySelectorAll('#backlog-import-list .backlog-import-row')];let added=0,merged=0;rows.forEach(row=>{const checkbox=row.querySelector('input[type="checkbox"]');if(!checkbox?.checked)return;const appId=Number(checkbox.dataset.appid);const source=backlogImportGames.find(game=>game.appId===appId);if(!source)return;const sourceTitle=String(source.title||'');const canMatchTitle=sourceTitle&&!/^Steam game #\d+$/i.test(sourceTitle);const titleKey=canMatchTitle?normalizeBackloggdTitle(sourceTitle):'';const existing=games.find(game=>Number(game.steamAppId)===appId||(titleKey&&normalizeBackloggdTitle(game.title)===titleKey));const selectedStatus=row.querySelector('select')?.value||'Backlog';if(existing){const wasSteamLinked=Boolean(existing.steamAppId);existing.steamAppId=appId;existing.steamLastSeenMinutes=existing.steamLastSeenMinutes===undefined&&wasSteamLinked?Number(source.minutes||0):existing.steamLastSeenMinutes;existing.platforms=Array.isArray(existing.platforms)?existing.platforms:['PC'];if(!existing.platforms.includes('PC'))existing.platforms.push('PC');addGameSource(existing,{type:'steam',id:String(appId),platform:'PC'});if(!existing.cover&&source.cover)existing.cover=source.cover;mergeSteamPlaytime(existing,source,wasSteamLinked);if(existing.status!==selectedStatus){const previous=existing.status;existing.status=selectedStatus;addGameHistory(existing,'status',{from:previous,to:selectedStatus},'Steam Import');}addGameHistory(existing,'import',null,'Steam Import');merged++;return;}const now=Date.now();const created={id:uid(),title:sourceTitle||`Steam game #${appId}`,status:selectedStatus,platform:'PC',platforms:['PC'],cover:source.cover||null,notes:null,genres:[],tags:['Steam Import'],rating:null,steamAppId:appId,steamLastSeenMinutes:Number.isFinite(Number(source.minutes))?Number(source.minutes):null,sources:[{type:'steam',id:String(appId),platform:'PC'}],playtime:Math.max(0,Number(source.minutes)||0)*60000,sessions:[],lastPlayed:null,added:now};games.unshift(created);addGameHistory(created,'added',null,'Steam Import',now);added++;});if(added||merged){save();pushToFb();buildFilterBar();renderGrid();updateStats();}document.getElementById('backlog-import-modal').classList.add('hidden');};
['game-modal','detail-modal','time-modal','refetch-modal','backlog-import-modal','backloggd-import-modal','steam-discovered-modal','settings-modal','steam-onboarding-modal','add-source-modal','sync-conflict-modal'].forEach(id=>document.getElementById(id).addEventListener('click',e=>{if(e.target===e.currentTarget){if(id==='sync-conflict-modal')return;else if(id==='settings-modal')settingsUi.close();else if(id==='add-source-modal')closeAddSourceModal();else if(id==='detail-modal')closeDetail();else if(id==='game-modal')closeModal();else if(id==='time-modal'){e.currentTarget.classList.add('hidden');closeDetail();}else e.currentTarget.classList.add('hidden');}}));
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(document.getElementById('quick-status-menu')){closeQuickStatusMenu();return;}if(!document.getElementById('sync-conflict-modal').classList.contains('hidden'))return;if(!document.getElementById('qr-modal').classList.contains('hidden')){closeProfileQr();return;}if(!document.getElementById('random-modal').classList.contains('hidden')){closeRandomBacklog();return;}if(!document.getElementById('settings-modal').classList.contains('hidden')){settingsUi.close();return;}if(!document.getElementById('add-source-modal').classList.contains('hidden')){closeAddSourceModal();return;}if(!document.getElementById('game-modal').classList.contains('hidden')){closeModal();return;}if(!document.getElementById('time-modal').classList.contains('hidden')){document.getElementById('time-modal').classList.add('hidden');closeDetail();return;}if(!document.getElementById('detail-modal').classList.contains('hidden')){closeDetail();return;}['refetch-modal','backlog-import-modal','backloggd-import-modal','steam-discovered-modal','steam-onboarding-modal'].forEach(id=>document.getElementById(id).classList.add('hidden'));});
document.addEventListener('visibilitychange',()=>{ if(!document.hidden&&activeGameId&&activeStart){clearInterval(timerInterval);tickTimer();timerInterval=setInterval(tickTimer,500);} });
window.addEventListener('beforeunload',()=>{if(activeGameId)stopTimer(false);});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&nintendoPendingNotice.length){showNintendoToast(nintendoPendingNotice);nintendoPendingNotice=[];localStorage.removeItem(profileStorageKey('gv-nintendo-pending-notice-v1'));}});

// INIT
captureInterruptedSession();
document.querySelectorAll('.filter-tab').forEach(button=>button.classList.toggle('active',button.dataset.filter===filter));
buildFilterBar(); updateSessionBar(); updateStats(); renderGrid();
perfMetrics.record('initialReady',performance.now(),games.length);

// --- PRG ACCOUNT ---
let loginHideTimer=null;
function showLogin(){const overlay=document.getElementById('login-overlay');if(loginHideTimer){clearTimeout(loginHideTimer);loginHideTimer=null;}overlay.style.display='flex';overlay.style.pointerEvents='auto';document.getElementById('auth-email').value='';document.getElementById('auth-password').value='';document.getElementById('login-error').style.display='none';requestAnimationFrame(()=>{overlay.style.opacity='1';document.getElementById('auth-email')?.focus();});}
function hideLogin(){const overlay=document.getElementById('login-overlay');if(loginHideTimer)clearTimeout(loginHideTimer);overlay.style.opacity='0';loginHideTimer=setTimeout(()=>{overlay.style.display='none';overlay.style.pointerEvents='none';loginHideTimer=null;},300);}
function showAuthError(message){const el=document.getElementById('login-error');el.textContent=message;el.style.display='block';feedbackUi.announce(message,{kind:'error'});}
async function submitAuth(){const email=document.getElementById('auth-email').value.trim(),password=document.getElementById('auth-password').value,button=document.getElementById('auth-submit-btn');if(!fbAuth){showAuthError('Firebase ще завантажується. Зачекай кілька секунд і спробуй ще раз.');return;}if(!email||!password){showAuthError('Введи email і пароль.');return;}button.disabled=true;try{await window._fbImports.signInWithEmailAndPassword(fbAuth,email,password);}catch(error){const messages={'auth/invalid-credential':'Невірний email або пароль.','auth/invalid-email':'Перевір email.','auth/network-request-failed':'Немає з’єднання з Firebase.','auth/too-many-requests':'Забагато спроб. Зачекай трохи.','auth/operation-not-allowed':'Цей спосіб входу не увімкнено у Firebase Console.'};showAuthError(messages[error.code]||`Помилка входу (${error.code||'unknown'}).`);console.error('[Auth]',error);}finally{button.disabled=false;}}
async function loginWithGoogle(){try{await window._fbImports.signInWithPopup(fbAuth,new window._fbImports.GoogleAuthProvider());}catch(error){console.error('[Auth] Google login',error);showAuthError('Google-вхід не відкрився. Спробуй Email/Password у лаунчері.');}}
async function resetAuthPassword(){const email=document.getElementById('auth-email').value.trim();if(!fbAuth){showAuthError('Firebase ще завантажується.');return;}if(!email){showAuthError('Спочатку введи email, потім натисни «Забув пароль?».');return;}try{await window._fbImports.sendPasswordResetEmail(fbAuth,email);showAuthError('Лист для скидання пароля надіслано. Перевір пошту.');}catch(error){const message=error.code==='auth/user-not-found'?'Акаунт з таким email не знайдено.':error.code==='auth/invalid-email'?'Перевір email.':'Не вдалося надіслати лист для скидання.';showAuthError(message);}}
document.getElementById('auth-submit-btn').onclick=submitAuth;
document.getElementById('auth-google-btn').onclick=loginWithGoogle;
document.getElementById('auth-reset-btn').onclick=resetAuthPassword;
['auth-email','auth-password'].forEach(id=>document.getElementById(id).addEventListener('keydown',event=>{if(event.key==='Enter')submitAuth();}));
document.getElementById('sync-badge')?.addEventListener('click',openStatsReport);
document.getElementById('public-recap-toggle')?.addEventListener('change',async event=>{if(!currentUser)return;localStorage.setItem(profileStorageKey('gv-public-recap-v1'),event.target.checked?'1':'0');try{await publishStatsDashboard();if(!event.target.checked){localStorage.setItem(profileStorageKey('gv-public-library-v1'),'0');updateProfileUI();}}catch(error){console.warn('[Privacy] Could not update public recap:',error);event.target.checked=!event.target.checked;localStorage.setItem(profileStorageKey('gv-public-recap-v1'),event.target.checked?'1':'0');}});
document.getElementById('public-library-toggle')?.addEventListener('change',async event=>{if(!currentUser)return;const enabled=event.target.checked;if(enabled&&localStorage.getItem(profileStorageKey('gv-public-recap-v1'))==='0'){event.target.checked=false;return;}localStorage.setItem(profileStorageKey('gv-public-library-v1'),enabled?'1':'0');try{await publishStatsDashboard(undefined,games,{forceLibraryChoice:true});}catch(error){console.warn('[Privacy] Could not update public library:',error);event.target.checked=!enabled;localStorage.setItem(profileStorageKey('gv-public-library-v1'),event.target.checked?'1':'0');}});
// The profile link as a QR code: a friend points a phone at the screen.
let qrOpener=null;
function openProfileQr(){
  if(!currentUser){showAuthError(t('Увійди в PRG Account, щоб отримати персональне посилання.'));showLogin();return;}
  const url=currentUser.uid===PRG_OWNER_UID?`https://${PRG_SITE_HOST}/`:`https://${PRG_SITE_HOST}/?u=${encodeURIComponent(currentUser.uid)}`;
  qrOpener=document.activeElement;
  document.getElementById('qr-code').replaceChildren(window.PRGQr.svg(url,t('QR-код твоєї бібліотеки')));
  document.getElementById('qr-link').textContent=url;
  document.getElementById('qr-modal').classList.remove('hidden');
  document.getElementById('qr-close').focus({preventScroll:true});
}
function closeProfileQr(){document.getElementById('qr-modal').classList.add('hidden');qrOpener?.focus?.({preventScroll:true});qrOpener=null;}
document.getElementById('profile-qr-btn').onclick=openProfileQr;
document.getElementById('qr-close').onclick=closeProfileQr;
document.getElementById('qr-modal').addEventListener('click',event=>{if(event.target===event.currentTarget)closeProfileQr();});
document.getElementById('copy-profile-link-btn').onclick=async()=>{if(!currentUser){showAuthError('Увійди в PRG Account, щоб отримати персональне посилання.');showLogin();return;}const url=`https://${PRG_SITE_HOST}/?u=${currentUser.uid}`;try{await navigator.clipboard.writeText(url);document.getElementById('profile-link').textContent='Посилання скопійовано';}catch{document.getElementById('profile-link').textContent=url;}};
document.getElementById('clear-local-data-btn')?.addEventListener('click',()=>{if(!currentUser||!confirm('Очистити локальну копію бібліотеки на цьому ПК? Хмарні дані залишаться.'))return;games=[];localStorage.removeItem(profileStorageKey('gv-games'));localStorage.removeItem(profileStorageKey('gv-local-ts'));localStorage.removeItem(syncBaseKey());syncState.clearDirty();clearPendingLibrarySync();renderLocalLibrary();});
document.getElementById('delete-cloud-data-btn')?.addEventListener('click',async event=>{
  const user=currentUser;
  if(syncState.snapshot().writing){setNintendoSyncStatus(currentLanguage==='en'?'Wait for sync to finish, then try again.':'Зачекай завершення синхронізації та спробуй ще раз.');return;}
  if(!user||!confirm(currentLanguage==='en'
    ?'Delete this account’s cloud library, its local copy, and public Recap? This cannot be undone.'
    :'Видалити хмарну бібліотеку, її локальну копію та публічний Recap цього акаунта? Це незворотно.'))return;
  const button=event.currentTarget;button.disabled=true;
  clearUserSyncRetry();clearTimeout(syncDebounceTimer);syncDebounceTimer=null;
  if(fbUnsub){fbUnsub();fbUnsub=null;}syncActive=false;
  try{
    const{doc,deleteDoc,writeBatch,getDocsFromServer}=window._fbImports;
    const snapshots=await Promise.all([legacyGamesRef(user),userGamesRef(user),userSessionsRef(user)].map(ref=>getDocsFromServer(ref)));
    const documents=snapshots.flatMap(snapshot=>snapshot.docs);
    for(let offset=0;offset<documents.length;offset+=300){
      const batch=writeBatch(fbDb);
      documents.slice(offset,offset+300).forEach(item=>batch.delete(item.ref));
      await batch.commit();
    }
    await deleteDoc(doc(fbDb,'public-dashboard',user.uid));
    await deleteDoc(doc(fbDb,'users',user.uid,'profile','library'));
    if(currentUser?.uid!==user.uid)return;
    games=[];documentGeneration=null;documentOrderIds=[];documentExpectedCount=0;sessionExpectedCount=0;
    localStorage.removeItem(profileStorageKey('gv-games'));localStorage.removeItem(profileStorageKey('gv-local-ts'));localStorage.removeItem(syncBaseKey());
    syncState.clearDirty();clearPendingLibrarySync();renderLocalLibrary();setSyncBadge('off');setNintendoSyncStatus(currentLanguage==='en'?'Cloud data deleted':'Хмарні дані видалено',true);
  }catch(error){setNintendoSyncStatus(`${currentLanguage==='en'?'Delete error':'Помилка видалення'}: ${error?.message||'unknown'}`);}
  finally{button.disabled=false;}
});
document.getElementById('sign-out-btn').onclick=async()=>{if(!currentUser)return;if(!confirm('Вийти з PRG Account на цьому ПК? Локальна копія бібліотеки залишиться.'))return;clearUserSyncRetry();clearTimeout(syncDebounceTimer);syncDebounceTimer=null;if(fbUnsub)fbUnsub();syncActive=false;await window._fbImports.signOut(fbAuth);};


// ── DEFERRED INIT — runs after full DOM render ─────────────────────────
window.addEventListener('DOMContentLoaded', () => {

  // ── WINDOW CONTROLS (Electron) ──
  const isElectron = !!window.launcher?.isElectron;
  const isMac = window.launcher?.platform === 'darwin';
  document.body.classList.toggle('macos', isMac);

  const winMin   = document.getElementById('win-min');
  const winMax   = document.getElementById('win-max');
  const winClose = document.getElementById('win-close');

  if(isElectron){
    winMin?.addEventListener('click', () => window.launcher.minimize());
    winMax?.addEventListener('click', async () => {
      await window.launcher.maximize();
      const isMax = await window.launcher.isMaximized();
      if(winMax) winMax.textContent = isMax ? '❐' : '□';
    });
    winClose?.addEventListener('click', () => window.launcher.hide());
  } else {
    document.querySelector('.win-controls')?.style.setProperty('display','none');
  }

  const compactBtn = document.getElementById('compact-toggle');
  compactBtn?.addEventListener('click', () => {
    window.launcher?.showMiniBar?.(miniBarState());
  });

  window.launcher?.onMiniPause?.(() => stopTimer(false));
  window.launcher?.onMiniLaunch?.(launchFromMiniTab);
  updateMiniBar();

});
