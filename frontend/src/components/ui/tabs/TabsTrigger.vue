<script setup lang="ts">
import type { TabsTriggerProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { reactiveOmit } from '@vueuse/core'
import { cn } from 'cn'
import { TabsTrigger, useForwardProps } from 'reka-ui'

const props = defineProps<TabsTriggerProps & { class?: HTMLAttributes['class'] }>()

const delegatedProps = reactiveOmit(props, 'class')

const forwardedProps = useForwardProps(delegatedProps)
</script>

<template>
  <TabsTrigger
    data-slot="tabs-trigger"
    :class="cn(
      'group/tab inline-flex items-center justify-center px-2 text-sm font-medium hover:text-foreground focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
      'group-data-[variant=default]/tabs-list:rounded-md group-data-[variant=default]/tabs-list:aria-selected:bg-primary group-data-[variant=default]/tabs-list:aria-selected:text-primary-foreground',
      'group-data-[variant=line]/tabs-list:min-h-11 group-data-[variant=line]/tabs-list:border-b-2 group-data-[variant=line]/tabs-list:border-transparent group-data-[variant=line]/tabs-list:py-2 group-data-[variant=line]/tabs-list:leading-tight group-data-[variant=line]/tabs-list:aria-selected:border-primary group-data-[variant=line]/tabs-list:aria-selected:text-foreground',
      props.class,
    )"
    v-bind="forwardedProps"
  >
    <span class="rounded-sm group-focus-visible/tab:outline group-focus-visible/tab:outline-1 group-focus-visible/tab:outline-offset-2 group-focus-visible/tab:outline-current"><slot /></span>
  </TabsTrigger>
</template>
