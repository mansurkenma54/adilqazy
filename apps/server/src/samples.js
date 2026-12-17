// The example olympiad and what assistants say in it. Nothing here describes a real person.

export const EXAMPLE = {
  en: 'Prove that among any five whole numbers there are three whose sum is divisible by 3.',
  ru: 'Докажите, что среди любых пяти целых чисел найдутся три, сумма которых делится на 3.',
  kk: 'Кез келген бес бүтін санның ішінен қосындысы 3-ке бөлінетін үш сан табылатынын дәлелдеңіз.',
};

export const WORDS = {
  en: {
    judge: 'Practice judge', org: 'Practice school',
    reason: 'Practice score, given by a program', answer: 'Practice answer, given by a program',
  },
  ru: {
    judge: 'Учебный судья', org: 'Учебная школа',
    reason: 'Учебный балл, поставила программа', answer: 'Учебный ответ, дала программа',
  },
  kk: {
    judge: 'Оқу төрешісі', org: 'Оқу мектебі',
    reason: 'Оқу ұпайы, бағдарлама қойды', answer: 'Оқу жауабы, бағдарлама берді',
  },
};

/** quality: about what a fair judge would give for the first and the second criterion. */
export const WORKS = [
  {
    name: 'Team Tulpar', quality: [6, 6],
    en: 'Look at remainders modulo 3. If all three remainders 0, 1, 2 appear, take one number of each: the sum of remainders is 3. Otherwise at most two different remainders appear among five numbers, so one of them appears at least three times. Take those three numbers: the sum of remainders is 0, 3 or 6. In every case the sum is divisible by 3.',
    ru: 'Рассмотрим остатки при делении на 3. Если встретились все три остатка 0, 1, 2, возьмём по одному числу: сумма остатков равна 3. Иначе среди пяти чисел не больше двух разных остатков, значит, один из них встречается хотя бы трижды. Возьмём эти три числа: сумма остатков 0, 3 или 6. В каждом случае сумма делится на 3.',
  },
  {
    name: 'Team Samruk', quality: [5, 4],
    en: 'There are three possible remainders and five numbers. By the pigeonhole principle either some remainder repeats three times, and those three fit, or all remainders are present, and one of each fits.',
    ru: 'Остатков три, а чисел пять. По принципу Дирихле либо какой-то остаток повторяется трижды, и эти три числа подходят, либо есть все остатки, и подходит по одному числу каждого.',
  },
  {
    name: 'Team Barys', quality: [3, 2],
    en: 'Take 1, 2, 3, 4, 5. Here 1 + 2 + 3 = 6. Take 2, 4, 5, 7, 8. Here 2 + 5 + 8 = 15. It works because numbers with equal remainders can be added.',
    ru: 'Возьмём 1, 2, 3, 4, 5. Тут 1 + 2 + 3 = 6. Возьмём 2, 4, 5, 7, 8. Тут 2 + 5 + 8 = 15. Это работает, потому что числа с равными остатками можно складывать.',
  },
  {
    name: 'Team Kyran', quality: [2, 1],
    en: 'Every third number is divisible by 3, so among five numbers there is always one divisible by 3, and the others can be chosen to fit.',
    ru: 'Каждое третье число делится на 3, поэтому среди пяти чисел всегда есть делящееся на 3, а остальные можно подобрать.',
  },
  {
    name: 'Team Arlan', quality: [4, 3],
    en: 'Assume no such three exist. Then no remainder appears three times, so there are at least three different remainders among five numbers. But then one of each gives a contradiction.',
    ru: 'Пусть таких трёх нет. Тогда ни один остаток не встречается трижды, значит, среди пяти чисел хотя бы три разных остатка. Но тогда по одному числу каждого дают противоречие.',
  },
  {
    name: 'Team Sunqar', quality: [4, 5],
    en: 'Let a, b, c be how many numbers give remainders 0, 1, 2. Then a + b + c = 5. If a, b, c are all positive, take one of each. If one of them is zero, the other two sum to 5, so one is at least 3, and three equal remainders sum to a multiple of 3.',
    ru: 'Пусть a, b, c показывают, сколько чисел дают остатки 0, 1, 2. Тогда a + b + c = 5. Если все они больше нуля, берём по одному числу. Если одно равно нулю, два других дают в сумме 5, значит, одно не меньше 3, а три равных остатка в сумме кратны 3.',
  },
];
