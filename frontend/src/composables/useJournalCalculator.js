import { ref, watch } from 'vue'

export function useJournalCalculator() {
  // Исходная структура пустой записи
  const createEmptyEntry = () => {
    const entry = {
      user_id: null,
      product_smiles: '',
      product_svg: '',
      product_preview_svg: '',
      product_molar_mass: null,
      product_moles: null,
      product_molar_ekv: 1.0,
      product_theoretical_mass: null,
      product_praktical_mass: null,
      product_yield_calc: null,
      procedure: '',
    }

    for (let i = 1; i <= 5; i++) {
      entry[`reagent${i}_smiles`] = ''
      entry[`reagent${i}_svg`] = ''
      entry[`reagent${i}_molar_mass`] = null
      entry[`reagent${i}_mass`] = null
      entry[`reagent${i}_moles`] = null
      entry[`reagent${i}_density`] = null
      entry[`reagent${i}_concentration`] = 1.0
      entry[`reagent${i}_volume`] = null
      entry[`reagent${i}_molar_ekv`] = i === 1 ? 1.0 : null
      entry[`reagent${i}_anchor`] = i === 1 ? 'mass' : 'molar_ekv'
    }
    return entry
  }

  const journalData = ref(createEmptyEntry())

  // --- Утилиты ---
  const toNum = (val) => {
    if (val === '' || val === null || val === undefined) return null
    const num = parseFloat(val)
    return Number.isFinite(num) ? num : null
  }

  const toPositiveOrDefault = (val, fallback) => {
    const num = toNum(val)
    return num !== null && num > 0 ? num : fallback
  }

  const roundStr = (val, decimals) => {
    if (val === null || !Number.isFinite(val)) return null
    return val.toFixed(decimals)
  }

  const calcVolume = (mass, density, concentration) => {
    if (mass > 0 && density > 0) {
      return roundStr(mass / (density * concentration), 2)
    }
    return null
  }

  const resetAnchors = (d) => {
    if (!d) return
    for (let i = 1; i <= 5; i++) {
      d[`reagent${i}_anchor`] = i === 1 ? 'mass' : 'molar_ekv'
    }
  }

  // --- Отслеживание источника изменений ---
  const TRACKED_KEYS = (() => {
    const keys = [
      'product_molar_mass',
      'product_molar_ekv',
      'product_praktical_mass',
    ]
    for (let i = 1; i <= 5; i++) {
      keys.push(
        `reagent${i}_molar_mass`,
        `reagent${i}_mass`,
        `reagent${i}_moles`,
        `reagent${i}_density`,
        `reagent${i}_concentration`,
        `reagent${i}_molar_ekv`
      )
    }
    return keys
  })()

  let lastSnapshot = {}

  const syncSnapshot = (d) => {
    if (!d) return
    const snap = {}
    for (const key of TRACKED_KEYS) {
      snap[key] = toNum(d[key])
    }
    lastSnapshot = snap
  }

  const detectChangedFields = (d) => {
    if (!d) return []
    const changed = []
    for (const key of TRACKED_KEYS) {
      if (toNum(d[key]) !== lastSnapshot[key]) {
        changed.push(key)
      }
    }
    return changed
  }

  syncSnapshot(journalData.value)

  // --- Модули расчёта ---
  const recalcReagent1 = (d, source) => {
    if (!d.reagent1_anchor) d.reagent1_anchor = 'mass'

    if (source === 'reagent1_molar_ekv') return

    const mw = toNum(d.reagent1_molar_mass)
    const mass = toNum(d.reagent1_mass)
    const moles = toNum(d.reagent1_moles)
    const dens = toNum(d.reagent1_density)
    const conc = toPositiveOrDefault(d.reagent1_concentration, 1.0)

    if (source === 'reagent1_moles') {
      d.reagent1_anchor = 'moles'
      const nextMass = (moles > 0 && mw > 0) ? roundStr(moles * mw, 3) : null
      d.reagent1_mass = nextMass
      d.reagent1_volume = calcVolume(toNum(nextMass), dens, conc)
      return
    }

    if (source === 'reagent1_mass') {
      d.reagent1_anchor = 'mass'
      d.reagent1_moles = (mass > 0 && mw > 0) ? roundStr(mass / mw, 4) : null
      d.reagent1_volume = calcVolume(mass, dens, conc)
      return
    }

    if (source === 'reagent1_density' || source === 'reagent1_concentration') {
      d.reagent1_volume = calcVolume(mass, dens, conc)
      return
    }

    // source === 'reagent1_molar_mass' или 'full'
    if (d.reagent1_anchor === 'moles' && moles > 0) {
      const nextMass = mw > 0 ? roundStr(moles * mw, 3) : null
      d.reagent1_mass = nextMass
      d.reagent1_volume = calcVolume(toNum(nextMass), dens, conc)
    } else if (mass > 0) {
      d.reagent1_moles = mw > 0 ? roundStr(mass / mw, 4) : null
      d.reagent1_volume = calcVolume(mass, dens, conc)
    } else if (moles > 0) {
      const nextMass = mw > 0 ? roundStr(moles * mw, 3) : null
      d.reagent1_mass = nextMass
      d.reagent1_volume = calcVolume(toNum(nextMass), dens, conc)
    } else {
      d.reagent1_volume = null
    }
  }

  const recalcSecondaryReagent = (d, idx, baseMoles, source) => {
    const anchorKey = `reagent${idx}_anchor`
    if (!d[anchorKey]) d[anchorKey] = 'molar_ekv'

    const ekv = toNum(d[`reagent${idx}_molar_ekv`])
    const mw = toNum(d[`reagent${idx}_molar_mass`])
    const mass = toNum(d[`reagent${idx}_mass`])
    const moles = toNum(d[`reagent${idx}_moles`])
    const dens = toNum(d[`reagent${idx}_density`])
    const conc = toPositiveOrDefault(d[`reagent${idx}_concentration`], 1.0)

    // 1. Изменены только плотность или концентрация
    if (source === `reagent${idx}_density` || source === `reagent${idx}_concentration`) {
      d[`reagent${idx}_volume`] = calcVolume(mass, dens, conc)
      return
    }

    // Определяем режим пересчёта для этого реагента
    let mode = d[anchorKey]
    if (source === `reagent${idx}_molar_ekv`) {
      mode = 'molar_ekv'
      d[anchorKey] = 'molar_ekv'
    } else if (source === `reagent${idx}_moles`) {
      mode = 'moles'
      d[anchorKey] = 'moles'
    } else if (source === `reagent${idx}_mass`) {
      mode = 'mass'
      d[anchorKey] = 'mass'
    } else if (source.startsWith('reagent1_')) {
      // При изменении лимитирующего реагента:
      // если ekv уже есть — масштабируем от ekv;
      // если ekv ещё не задан, но пользователь ранее ввёл mass/moles — сохраняем их и считаем ekv
      if (ekv > 0 || mode === 'molar_ekv') {
        mode = 'molar_ekv'
        d[anchorKey] = 'molar_ekv'
      }
    }

    // 2. Расчёт в зависимости от зафиксированного (якорного) поля
    if (mode === 'moles') {
      const nextMass = (moles > 0 && mw > 0) ? roundStr(moles * mw, 3) : null
      d[`reagent${idx}_mass`] = nextMass
      d[`reagent${idx}_volume`] = calcVolume(toNum(nextMass), dens, conc)
      d[`reagent${idx}_molar_ekv`] = (moles > 0 && baseMoles > 0) ? roundStr(moles / baseMoles, 3) : null
      return
    }

    if (mode === 'mass') {
      const exactMoles = (mass > 0 && mw > 0) ? (mass / mw) : null
      d[`reagent${idx}_moles`] = exactMoles !== null ? roundStr(exactMoles, 4) : null
      d[`reagent${idx}_volume`] = calcVolume(mass, dens, conc)
      d[`reagent${idx}_molar_ekv`] = (exactMoles !== null && baseMoles > 0) ? roundStr(exactMoles / baseMoles, 3) : null
      return
    }

    // mode === 'molar_ekv' (стандартный режим от эквивалентов)
    if (baseMoles > 0 && ekv > 0) {
      const molesVal = baseMoles * ekv
      d[`reagent${idx}_moles`] = roundStr(molesVal, 4)

      if (mw > 0) {
        const massNetto = toNum(d[`reagent${idx}_moles`]) * mw
        d[`reagent${idx}_mass`] = roundStr(massNetto, 3)
        d[`reagent${idx}_volume`] = calcVolume(massNetto, dens, conc)
      } else {
        d[`reagent${idx}_mass`] = null
        d[`reagent${idx}_volume`] = null
      }
    } else {
      d[`reagent${idx}_moles`] = null
      d[`reagent${idx}_mass`] = null
      d[`reagent${idx}_volume`] = null
    }
  }

  const recalcProduct = (d, baseMoles) => {
    const prodMw = toNum(d.product_molar_mass)
    const prodEkv = toPositiveOrDefault(d.product_molar_ekv, 1.0)
    const pracMass = toNum(d.product_praktical_mass)

    if (baseMoles > 0 && prodMw > 0) {
      d.product_theoretical_mass = roundStr(baseMoles * prodEkv * prodMw, 3)
    } else {
      d.product_theoretical_mass = null
    }

    const theorMass = toNum(d.product_theoretical_mass)
    d.product_moles = (pracMass > 0 && prodMw > 0) ? roundStr(pracMass / prodMw, 4) : null
    d.product_yield_calc = (pracMass > 0 && theorMass > 0) ? roundStr((pracMass / theorMass) * 100, 1) : null
  }

  // Основная функция пересчёта стехиометрии
  const calculateJournal = (sourceArg = 'full') => {
    const d = journalData.value
    if (!d) return

    const source = typeof sourceArg === 'string' ? sourceArg : 'full'

    // 1. Реагент 1 (Лимитирующий)
    if (source === 'full' || source.startsWith('reagent1_')) {
      recalcReagent1(d, source)
    }

    // 2. Базовые моли
    const r1Moles = toNum(d.reagent1_moles)
    const r1Ekv = toPositiveOrDefault(d.reagent1_molar_ekv, 1.0)
    const baseMoles = (r1Moles > 0 && r1Ekv > 0) ? (r1Moles / r1Ekv) : null

    // 3. Реагенты 2-5
    const needAllSecondary = source === 'full' || source.startsWith('reagent1_')
    for (let i = 2; i <= 5; i++) {
      if (needAllSecondary || source.startsWith(`reagent${i}_`)) {
        recalcSecondaryReagent(d, i, baseMoles, source)
      }
    }

    // 4. Продукт
    if (needAllSecondary || source.startsWith('product_')) {
      recalcProduct(d, baseMoles)
    }

    syncSnapshot(d)
  }

  // Очистка полей до числовых типов перед отправкой на бэкенд
  const getCleanDataForApi = () => {
    const source = journalData.value
    const cleanData = {}
    const excludeKeys = ['product_svg', 'product_preview_svg', 'id', 'user_id', 'date_added', 'date_modified']

    Object.keys(source).forEach(key => {
      if (excludeKeys.includes(key) || key.endsWith('_svg') || key.endsWith('_anchor')) return

      const val = source[key]
      const isNumeric = key.includes('mass') || key.includes('moles') ||
                        key.includes('ekv') || key.includes('density') ||
                        key.includes('concentration') || key.includes('volume') ||
                        key.includes('yield_calc')

      if (isNumeric) {
        cleanData[key] = (val === '' || val === null || val === undefined) ? null : parseFloat(val)
      } else {
        cleanData[key] = (val === '') ? null : val
      }
    })
    return cleanData
  }

  // Следим за изменениями и определяем точный источник триггера
  watch(journalData, (newVal) => {
    if (!newVal) return
    const changedFields = detectChangedFields(newVal)
    if (changedFields.length === 0) return

    // При загрузке записи из БД или сбросе формы возвращаем якоря по умолчанию
    if (changedFields.length > 1) {
      resetAnchors(newVal)
    }

    const source = changedFields.length === 1 ? changedFields[0] : 'full'
    calculateJournal(source)
  }, { deep: true })

  return {
    journalData,
    createEmptyEntry,
    calculateJournal,
    getCleanDataForApi
  }
}