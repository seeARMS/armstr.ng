import type { APIRoute } from 'astro'
import { respondWithCard } from '@/lib/card-response'

export const GET: APIRoute = (context) => respondWithCard(context, 'png')
