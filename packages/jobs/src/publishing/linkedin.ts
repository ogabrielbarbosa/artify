import { PublishFailure, type PublisherCtx, type PublishResult } from './publish-card.js'

export async function publishLinkedIn(_ctx: PublisherCtx): Promise<PublishResult> {
  throw new PublishFailure('internal', 'publicação no LinkedIn ainda não implementada')
}
