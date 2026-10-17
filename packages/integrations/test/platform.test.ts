import { describe, expectTypeOf, it } from 'vitest'
import type { Platform, PlatformSource, Platforms, Post, PostFormat, Profile } from '../src/index.js'

describe('tipos neutros de plataforma', () => {
  it('Platform cobre instagram e linkedin', () => {
    expectTypeOf<Platform>().toEqualTypeOf<'instagram' | 'linkedin'>()
  })

  it('PostFormat cobre os formatos de Instagram e LinkedIn', () => {
    expectTypeOf<PostFormat>().toEqualTypeOf<
      'reel' | 'carousel' | 'image' | 'text' | 'document' | 'video'
    >()
  })

  it('Platforms indexa a fonte por plataforma', () => {
    expectTypeOf<Platforms>().toEqualTypeOf<Record<Platform, PlatformSource>>()
  })

  it('Profile e Post carregam platformData', () => {
    expectTypeOf<Profile['platformData']>().toEqualTypeOf<Record<string, unknown>>()
    expectTypeOf<Post['platformData']>().toEqualTypeOf<Record<string, unknown>>()
  })

  it('PlatformSource expõe platform', () => {
    expectTypeOf<PlatformSource['platform']>().toEqualTypeOf<Platform>()
  })
})
