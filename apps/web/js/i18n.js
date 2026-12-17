import { contestErrors, contestWords } from './words-contest.js';

const words = {
  en: {
    navSubmit: 'Submit a work', navCheck: 'Check a file', language: 'Русский',
    testnet: (tip) => `Zcash testnet, block ${tip}`, simulation: 'Simulation, not Zcash',
    offline: 'Zcash is not answering',
    heroTitle: 'Olympiad results anyone can check',
    heroSheet: 'Write something here. The ornament is drawn from your text.',
    heroSample: 'Let the five numbers leave remainders 0, 1 or 2 when divided by 3.',
    heroNote: 'Change one letter and the whole ornament changes. That is how a swapped file gives itself away.',
    limitsTitle: 'What a seal does not prove',
    limits: 'It shows that this exact file existed by a certain block and has not changed. It does not show who wrote it, or that the solution is correct.',
    submitTitle: 'Submit a work', taskTitle: 'The task', criteria: 'Judged on',
    preparing: 'The rules and the task are being sealed in Zcash. Works open when both are in a block, usually within a few minutes.',
    file: 'Your work', fileHint: 'Any file up to 5 MB. Do not write your name inside it.',
    name: 'Your name or team', nameHint: 'This is a demo: use an invented name. Judges will not see it.',
    region: 'Region', regionHint: 'Judges from your region will not get your work.',
    choose: 'Choose a region', send: 'Seal my work', sending: 'Sealing…',
    regions: { Almaty: 'Almaty', Astana: 'Astana', Shymkent: 'Shymkent', Aktau: 'Aktau' },
    receiptTitle: 'Your receipt',
    states: {
      queued: ['Accepted', 'The seal is waiting to be written to Zcash.'],
      sending: ['Accepted', 'The seal is being written to Zcash.'],
      sent: ['Sent to Zcash', 'Waiting for the next block. This usually takes from one to several minutes.'],
      mined: ['Sealed in Zcash', ''],
    },
    minedText: (height) => `The seal is in block ${height}. Nobody can replace your work unnoticed now.`,
    noCode: 'You do not get a number for your work, and nobody should ask you for one. Only the system knows which work is whose until the results are out.',
    save: 'Save the receipt', copy: 'Copy my private link', copied: 'Link copied',
    linkNote: 'The private link opens this page. Keep it to yourself.',
    checkMine: 'Check my file', transaction: 'Transaction',
    explorer: 'An explorer shows this transaction, but not what is written in it.',
    checkTitle: 'Check a file', checkText: 'The comparison runs in your browser. The file is not uploaded.',
    receiptFile: 'Receipt', receiptHint: 'The file you saved after submitting.', workFile: 'File to check',
    receiptReady: 'Your receipt is already here. Choose a file only if you want another one.',
    check: 'Check the file', checking: 'Checking…',
    okTitle: 'The file has not changed', okText: (height) => `It matches the seal in Zcash block ${height}.`,
    changedTitle: 'This is not the same file', changedText: 'Its contents differ from the work that was sealed.',
    absentTitle: 'The seal is not in a block yet', absentText: 'The file matches the receipt, but Zcash has not confirmed the record. Try again in a few minutes.',
    fromReceipt: 'In the receipt', fromFile: 'In this file',
    cheat: 'Change one byte and check again', cheated: 'One byte was changed in a copy. Your file is untouched.',
    trust: 'Until the results are out, the record is read through this site’s server, and its signature is checked in your browser.',
    back: 'Back to the start', notFoundTitle: 'There is no such page',
    errors: {
      'not-open': 'Works are not being accepted right now.', 'empty-file': 'The file is empty. Choose another one.',
      'file-too-big': 'The file is larger than 5 MB. Choose a smaller one.', 'bad-name': 'Enter a name of up to 80 characters.',
      'bad-region': 'Choose a region from the list.', 'already-submitted': 'This page has already sent another work. Reload it to submit a new one.',
      'too-many-requests': 'Too many requests from your network. Try again in an hour.', full: 'This demo has reached its limit of works.',
      'not-found': 'No work was found for this link. Check that you copied all of it.',
      'bad-receipt': 'This is not an AdilQazy receipt. Choose the .json file you saved.',
      'wrong-network': 'This receipt belongs to another network.',
      offline: 'The server did not answer. Check the connection and try again.',
      other: 'Something broke on the server. Try again in a minute.',
    },
    foot: 'A demo for Zcash Build Weekend. All judges and contestants here are invented.',
  },
  ru: {
    navSubmit: 'Сдать работу', navCheck: 'Проверить файл', language: 'English',
    testnet: (tip) => `Тестовая сеть Zcash, блок ${tip}`, simulation: 'Симуляция, не Zcash',
    offline: 'Zcash не отвечает',
    heroTitle: 'Итог олимпиады, который может проверить каждый',
    heroSheet: 'Напишите здесь что-нибудь. Узор рисуется из вашего текста.',
    heroSample: 'Пусть пять чисел дают при делении на 3 остатки 0, 1 или 2.',
    heroNote: 'Измените одну букву, и поменяется весь узор. Так подменённый файл выдаёт себя.',
    limitsTitle: 'Чего печать не доказывает',
    limits: 'Она показывает, что именно этот файл существовал к определённому блоку и не менялся. Она не показывает, кто его написал и верно ли решение.',
    submitTitle: 'Сдать работу', taskTitle: 'Задача', criteria: 'Что оценивают',
    preparing: 'Правила и задача запечатываются в Zcash. Приём откроется, когда обе записи попадут в блок, обычно через несколько минут.',
    file: 'Ваша работа', fileHint: 'Любой файл до 5 МБ. Не пишите внутри своё имя.',
    name: 'Имя или команда', nameHint: 'Это демонстрация: впишите выдуманное имя. Судьи его не увидят.',
    region: 'Регион', regionHint: 'Судьи из вашего региона вашу работу не получат.',
    choose: 'Выберите регион', send: 'Запечатать работу', sending: 'Запечатываем…',
    regions: { Almaty: 'Алматы', Astana: 'Астана', Shymkent: 'Шымкент', Aktau: 'Актау' },
    receiptTitle: 'Ваша квитанция',
    states: {
      queued: ['Работа принята', 'Печать ждёт записи в Zcash.'],
      sending: ['Работа принята', 'Печать записывается в Zcash.'],
      sent: ['Отправлено в Zcash', 'Ждём следующий блок. Обычно это занимает от одной до нескольких минут.'],
      mined: ['Запечатано в Zcash', ''],
    },
    minedText: (height) => `Печать в блоке ${height}. Теперь незаметно подменить вашу работу нельзя.`,
    noCode: 'Номера работы у вас нет, и никто не должен его спрашивать. До объявления итогов только система знает, где чья работа.',
    save: 'Сохранить квитанцию', copy: 'Скопировать личную ссылку', copied: 'Ссылка скопирована',
    linkNote: 'По личной ссылке открывается эта страница. Никому её не показывайте.',
    checkMine: 'Проверить мой файл', transaction: 'Транзакция',
    explorer: 'В обозревателе видна сама транзакция, но не то, что в ней написано.',
    checkTitle: 'Проверить файл', checkText: 'Сравнение идёт в вашем браузере. Файл никуда не отправляется.',
    receiptFile: 'Квитанция', receiptHint: 'Файл, который вы сохранили после сдачи.', workFile: 'Файл для проверки',
    receiptReady: 'Ваша квитанция уже здесь. Выберите файл, только если нужна другая.',
    check: 'Проверить файл', checking: 'Проверяем…',
    okTitle: 'Файл не изменился', okText: (height) => `Он совпал с печатью в блоке Zcash ${height}.`,
    changedTitle: 'Это другой файл', changedText: 'Его содержимое отличается от работы, которую запечатали.',
    absentTitle: 'Печати ещё нет в блоке', absentText: 'Файл совпал с квитанцией, но Zcash пока не подтвердил запись. Проверьте ещё раз через несколько минут.',
    fromReceipt: 'В квитанции', fromFile: 'В этом файле',
    cheat: 'Изменить один байт и проверить снова', cheated: 'Один байт изменён в копии. Ваш файл не тронут.',
    trust: 'До объявления итогов запись читается через сервер сайта, а её подпись проверяет ваш браузер.',
    back: 'На главную', notFoundTitle: 'Такой страницы нет',
    errors: {
      'not-open': 'Сейчас работы не принимаются.', 'empty-file': 'Файл пустой. Выберите другой.',
      'file-too-big': 'Файл больше 5 МБ. Выберите файл поменьше.', 'bad-name': 'Впишите имя не длиннее 80 символов.',
      'bad-region': 'Выберите регион из списка.', 'already-submitted': 'С этой страницы уже сдана другая работа. Обновите её, чтобы сдать новую.',
      'too-many-requests': 'Слишком много запросов из вашей сети. Попробуйте через час.', full: 'В этой демонстрации больше нет мест.',
      'not-found': 'По этой ссылке работа не найдена. Проверьте, что скопировали её целиком.',
      'bad-receipt': 'Это не квитанция AdilQazy. Выберите сохранённый файл .json.',
      'wrong-network': 'Эта квитанция из другой сети.',
      offline: 'Сервер не ответил. Проверьте связь и попробуйте снова.',
      other: 'На сервере что-то сломалось. Попробуйте через минуту.',
    },
    foot: 'Демонстрация для Zcash Build Weekend. Все судьи и участники здесь выдуманы.',
  },
};

for (const code of ['en', 'ru']) {
  Object.assign(words[code], contestWords[code]);
  Object.assign(words[code].errors, contestErrors[code]);
}

const saved = () => { try { return localStorage.getItem('language'); } catch { return null; } };
export let lang = saved() ?? (/^(ru|kk|ky|be|uk)/.test(navigator.language) ? 'ru' : 'en');
export let t = words[lang];

export function switchLanguage() {
  lang = lang === 'ru' ? 'en' : 'ru';
  t = words[lang];
  try { localStorage.setItem('language', lang); } catch { /* private mode */ }
}
export const errorText = (code) => t.errors[code] ?? t.errors.other;
