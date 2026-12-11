import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import AlertNote from '../AlertNote.vue'
import ActionRow from '../ActionRow.vue'
import AppButton from '../AppButton.vue'
import AppCard from '../AppCard.vue'
import BackLink from '../BackLink.vue'
import ChipTag from '../ChipTag.vue'
import FormField from '../FormField.vue'
import HintText from '../HintText.vue'
import PageHeader from '../PageHeader.vue'
import RadioRow from '../RadioRow.vue'
import SelectField from '../SelectField.vue'
import SettingsItem from '../SettingsItem.vue'
import SubHeading from '../SubHeading.vue'
import ToggleRow from '../ToggleRow.vue'
import DayStrip from '../DayStrip.vue'
import SegmentBar from '../SegmentBar.vue'
import SheetPanel from '../SheetPanel.vue'
import StatTile from '../StatTile.vue'
import TabBar from '../TabBar.vue'

const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }, { path: '/x', component: { template: '<div />' } }] })
const plugins = [router]

describe('AppCard', () => {
  it('renders the heading with a note and the slot', () => {
    const wrapper = mount(AppCard, { props: { title: 'Titel', note: 'noot' }, slots: { default: '<p>inhoud</p>' } })
    expect(wrapper.classes()).toContain('card')
    expect(wrapper.find('h3').text()).toBe('Titel noot')
    expect(wrapper.find('h3 span').classes()).toEqual(['muted', 'small'])
    expect(wrapper.text()).toContain('inhoud')
  })
  it('can be a form without a heading', () => {
    const wrapper = mount(AppCard, { props: { as: 'form' } })
    expect(wrapper.element.tagName).toBe('FORM')
    expect(wrapper.find('h3').exists()).toBe(false)
  })
})

describe('PageHeader', () => {
  it('shows the title and the actions', () => {
    const wrapper = mount(PageHeader, { props: { title: 'Coach' }, slots: { default: '<button>x</button>' } })
    expect(wrapper.find('h2').text()).toBe('Coach')
    expect(wrapper.find('button').exists()).toBe(true)
  })
})

describe('AppButton', () => {
  it('is a plain button of type button by default, with variant and size classes', () => {
    const wrapper = mount(AppButton, { props: { variant: 'primary', size: 'small' }, slots: { default: 'Ok' } })
    expect(wrapper.element.tagName).toBe('BUTTON')
    expect(wrapper.attributes('type')).toBe('button')
    expect(wrapper.classes()).toEqual(['btn', 'primary', 'small'])
  })
  it('can submit and be disabled', () => {
    const wrapper = mount(AppButton, { props: { type: 'submit', disabled: true } })
    expect(wrapper.attributes('type')).toBe('submit')
    expect(wrapper.attributes('disabled')).toBeDefined()
  })
  it('renders a router link or a plain link', () => {
    expect(mount(AppButton, { props: { to: '/x' }, global: { plugins } }).attributes('href')).toBe('/x')
    expect(mount(AppButton, { props: { href: 'webcal://x' } }).attributes('href')).toBe('webcal://x')
  })
})

describe('FormField', () => {
  it('binds the model and passes attributes to the input', async () => {
    const wrapper = mount(FormField, { props: { label: 'Naam', modelValue: 'a', type: 'text', maxlength: '5', error: 'fout' } })
    const input = wrapper.find('input')
    expect(input.attributes('maxlength')).toBe('5')
    expect(wrapper.find('label').classes()).toContain('field')
    expect(wrapper.text()).toContain('fout')
    await input.setValue('b')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['b'])
  })
})

describe('SelectField', () => {
  it('renders options and groups and updates the model', async () => {
    const wrapper = mount(SelectField, {
      props: { label: 'Kies', modelValue: '1', options: [{ value: '1', label: 'Een' }, { value: '2', label: 'Twee' }], groups: [{ label: 'Groep', items: [{ value: '3', label: 'Drie' }] }] },
    })
    expect(wrapper.findAll('option')).toHaveLength(3)
    expect(wrapper.find('optgroup').attributes('label')).toBe('Groep')
    await wrapper.find('select').setValue('2')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['2'])
  })
  it('works without options (slots only)', () => {
    const wrapper = mount(SelectField, { props: { label: 'Kies', modelValue: '' }, slots: { before: '<option value="">Kies…</option>', default: '<option value="x">X</option>' } })
    expect(wrapper.findAll('option')).toHaveLength(2)
  })
})

describe('ToggleRow and RadioRow', () => {
  it('toggles and shows the hint', async () => {
    const wrapper = mount(ToggleRow, { props: { label: 'Piepjes', hint: 'Uitleg', modelValue: false } })
    expect(wrapper.find('small').text()).toBe('Uitleg')
    await wrapper.find('input').setValue(true)
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([true])
  })
  it('has no hint element without a hint', () => {
    expect(mount(ToggleRow, { props: { label: 'x', modelValue: true } }).find('small').exists()).toBe(false)
  })
  it('selects a radio value', async () => {
    const wrapper = mount(RadioRow, { props: { name: 'mode', value: 'mix', label: 'Mix', hint: 'h', modelValue: 'background' } })
    await wrapper.find('input').setValue(true)
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['mix'])
    expect(wrapper.find('small').text()).toBe('h')
  })
})

describe('small pieces', () => {
  it('renders a settings item as a link', () => {
    const wrapper = mount(SettingsItem, { props: { to: '/x', icon: '🔊', title: 'Signalen', hint: 'Piepjes' }, global: { plugins } })
    expect(wrapper.attributes('href')).toBe('/x')
    expect(wrapper.find('b').text()).toBe('Signalen')
  })
  it('renders hint, back link, action row and sub heading', () => {
    expect(mount(HintText, { slots: { default: 'tekst' } }).classes()).toEqual(['muted', 'small'])
    expect(mount(BackLink, { props: { to: '/x' }, slots: { default: '‹ Terug' }, global: { plugins } }).classes()).toContain('back-link')
    expect(mount(ActionRow, { slots: { default: 'x' } }).classes()).toContain('actions')
    expect(mount(SubHeading, { slots: { default: 'x' } }).classes()).toContain('settings-sub')
  })
})

describe('ChipTag, HintText span and ToggleRow slot', () => {
  it('renders a chip and an inline hint', () => {
    const chip = mount(ChipTag, { slots: { default: 'x' }, attrs: { class: 'pain-chip' } })
    expect(chip.classes()).toEqual(expect.arrayContaining(['chip', 'pain-chip']))
    expect(mount(HintText, { props: { as: 'span' }, slots: { default: 'x' } }).element.tagName).toBe('SPAN')
  })
  it('passes attributes to the checkbox and renders rich label content', () => {
    const wrapper = mount(ToggleRow, { props: { modelValue: false }, attrs: { name: 'run-1', disabled: true }, slots: { default: '<strong>Dag</strong>' } })
    const input = wrapper.find('input')
    expect(input.attributes('name')).toBe('run-1')
    expect(input.attributes('disabled')).toBeDefined()
    expect(wrapper.find('strong').text()).toBe('Dag')
  })
})

describe('AlertNote', () => {
  it('renders the warning block with the sign and the slot', () => {
    const wrapper = mount(AlertNote, { slots: { default: 'pas op' } })
    expect(wrapper.classes()).toEqual(['warning', 'small'])
    expect(wrapper.text()).toBe('⚠️ pas op')
  })
})

describe('StatTile', () => {
  it('shows value, unit and label', () => {
    const wrapper = mount(StatTile, { props: { value: '5,2', unit: 'km', label: 'rondje' } })
    expect(wrapper.find('.num').text()).toBe('5,2km')
    expect(wrapper.text()).toContain('rondje')
  })
})

describe('DayStrip', () => {
  it('renders a cell per day with its state class', () => {
    const wrapper = mount(DayStrip, { props: { days: [{ day: '2026-12-07', label: 'ma', text: '✓', state: 'done' }, { day: '2026-12-08', label: 'di', text: '8' }] } })
    expect(wrapper.findAll('.day-cell')).toHaveLength(2)
    expect(wrapper.find('.day-cell').classes()).toContain('done')
  })
})

describe('SegmentBar', () => {
  it('renders one block per segment with its flex and colour', () => {
    const wrapper = mount(SegmentBar, { props: { segments: [{ flex: 0.25, color: '#fff' }, { flex: 0.75, color: '#000' }] } })
    expect(wrapper.findAll('i')).toHaveLength(2)
    expect(wrapper.findAll('i')[1]?.attributes('style')).toContain('flex: 0.75')
  })
})

describe('TabBar', () => {
  it('marks the active tab', () => {
    const tabs = [{ to: '/', icon: 'a', label: 'Home', name: 'home' }, { to: '/x', icon: 'b', label: 'Plan', name: 'plan' }]
    const wrapper = mount(TabBar, { props: { tabs, active: 'plan' }, global: { plugins } })
    expect(wrapper.findAll('a')[1]?.classes()).toContain('active')
    expect(wrapper.findAll('a')[0]?.classes()).not.toContain('active')
  })
})

describe('SheetPanel', () => {
  it('shows only when open and closes on the button and Escape', async () => {
    const wrapper = mount(SheetPanel, { props: { open: false, title: 'Filter' }, slots: { default: '<p>x</p>' } })
    expect(wrapper.find('.sheet').exists()).toBe(false)
    await wrapper.setProps({ open: true })
    expect(wrapper.find('.sheet').attributes('role')).toBe('dialog')
    await wrapper.find('.sheet-close').trigger('click')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(wrapper.emitted('close')).toHaveLength(2)
    wrapper.unmount()
  })
})
