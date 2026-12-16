import { useEventListener } from '@vueuse/core'
import { computed, ref, type Ref } from 'vue'
import { matchSectionPath, sectionPaths, timePath } from '../sectionPaths'

export type SubmissionState = 'idle' | 'pending' | 'unknown'

export function isPlainLinkClick(event: MouseEvent) {
  return !event.defaultPrevented && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
}

export function usePageNavigation(submission: Ref<SubmissionState>) {
  const initial = matchSectionPath(location.pathname)
  let position = history.state?.position ?? 0
  // A new document has no reviewed draft, even if the catalog GET later fails.
  const initialPath = initial?.root === sectionPaths.management && !initial.managementSection
    ? sectionPaths.formats : initial?.confirm && initial.id ? timePath(initial.id) : location.href
  history.replaceState({ position }, '', initialPath)
  const pathname = ref(location.pathname)
  const route = computed(() => matchSectionPath(pathname.value))
  let restoring = false
  let afterRestore: (() => void) | undefined

  function navigate(path: string, replace = false) {
    if (path === sectionPaths.management) path = sectionPaths.formats
    if (path === pathname.value || submission.value === 'pending') return
    if (restoring) {
      afterRestore ??= () => navigate(path, replace)
      return
    }
    if (replace) history.replaceState({ position }, '', path)
    else history.pushState({ position: ++position }, '', path)
    pathname.value = location.pathname
  }

  useEventListener(window, 'popstate', () => {
    const target = history.state?.position ?? 0
    if ((restoring || submission.value === 'pending') && target !== position) {
      // Undo the traversal without discarding the user's existing forward entries.
      restoring = true
      history.go(position - target)
      return
    }
    position = target
    pathname.value = location.pathname
    restoring = false
    afterRestore?.()
    afterRestore = undefined
  })

  function follow(event: MouseEvent, path: string) {
    if (!isPlainLinkClick(event)) return
    event.preventDefault()
    navigate(path)
  }
  return { route, navigate, follow }
}
