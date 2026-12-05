// Own fictional handles. The same alias is displayed in every language.
export const leagueAliasVersion='fictional-v1';

export const leagueAliasPools=[
  [
    'тихий_чай','Лёша 74','тёплый лёд','Шумок','Стриж_5','Вьюн','Ладога','переулок',
    'Лунный мох','Плющ','Рыжий Шаг','вторая полка','Журавль','Скрипка','Снегирь','пыльца',
    'Уголёк','Носок42','Пихта','рыжая кисть','Дымок','Лисий След','Платан','ноль_по_краю',
    'Звук Дождя','Гроза','кружка.слева','Клюква','Дуня_8','Саша и мел','Медный Ключ','шафран',
    'синица','Мотылёк','Юра в тумане','Точка_И','Брусника','Ольха','на виражах','Кнопка17',
    'Тальник','слой инея','Нить','Речной Песок','косой луч','Дятел','чуть левее','Соты',
    'Пуансон','глина_7','камыш','Фонарь','Крендель','солёный ветер','Шишка','Ёлка_сбоку',
    'рябина','Теплоход','латка','Горсть Мела',
  ],
  [
    'moss.tea','Kiyo_17','Tin Pigeon','duskfern','Poppy Dial','softrelay','Oriel_9','inkwell',
    'Pip & Ash','bramblebit','Jules at Dawn','lowtide','Treble 43','Greypatch','copperseed','Orbit Finch',
    'millpond','fable.fold','Honey Ox','Otis_06','velvetdust','nightjar','Silver Nib','Corduroy',
    'reedlane','Echo at 4','Ivy_Thread','Cask','Moth Post','hazelvolt','palecomet','Juniper 5',
    'cloverglass','cinder.paw','Nine Pebbles','sundial_8','Featherstep','sablewire','Wren in Fog','bookend',
    'marblewhisk','faint bell','Ginkgo_3','Blue Ferry','chalkcrumb','Fern Ledger','graniteink','Milo North',
    'Lampwright','frostmint','Yarrow_16','paperboat','Glintwood','Amber Hush','rooklet','drydock',
    'sugarorbit','Tess & Ink','Maple Brim','dune.pulse','fennelshot','Lark at Noon','Jutefox','silt_11',
    'fiddleleaf','Fablepack','sleepy coil','rustedkey',
  ],
  [
    '小雨听风','青柠','风铃巷','松间茶','薄荷星','纸飞机','雨打芭蕉','海盐橘子',
    '小栗子','蓝陶杯','秋灯','三点风','橘灯','桂花米','风过石桥','小石墨',
    '云边邮局','竹影','霜柚','芝麻球','砂糖窗','清晨鸟','半杯乌龙','微风慢行',
    '旧书签','晴天邮轮','奶油贝壳','梨花巷','一只灰鹭','星河纸船','松果队长','纸上风筝',
  ],
  [
    'みずたま','月のしずく','うすあかり','雪うさぎ','まめ時計','あさつゆ','小舟と星','にじ筆',
    '砂糖ぐも','ねずみ色','こはく窓','灯台ノート','きつね雨','碧い切符','ふゆ木','ゆず小町',
    '墨つぼ','雲のしおり','つばめ便','潮風マメ','まどべ猫','星くず茶','鈴のね','紅葉ごよみ',
    'あおい雫','くるみ橋','とんぼ石','春の窓','ひだまり坂','アカネ葉','こむぎ舟','雨のボタン',
  ],
] satisfies readonly (readonly string[])[];

export const leagueAliases=new Set(leagueAliasPools.flat());
