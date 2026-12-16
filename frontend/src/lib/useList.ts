import { onMounted, shallowRef } from 'vue'
import { isJson } from '../meetingType'

type ListState<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready', items: T[] }

export function useList<T>(
  request: (options: { throwOnError: true, redirect: 'error' }) => Promise<{ response: Response, data: T[] }>,
  usableItem: (item: T) => boolean,
) {
  const state = shallowRef<ListState<T>>({ status: 'loading' })

  async function load() {
    state.value = { status: 'loading' }
    try {
      const { response, data } = await request({ throwOnError: true, redirect: 'error' })
      if (response.status === 200 && isJson(response) && Array.isArray(data) && data.every(usableItem)) {
        state.value = { status: 'ready', items: data }
        return
      }
    } catch {
      // Сбой чтения не означает, что список пуст.
    }
    state.value = { status: 'error' }
  }

  onMounted(load)
  return { state, load }
}
