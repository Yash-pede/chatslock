import { Hono } from "hono"
import { handle } from "@hono/aws-lambda"
import type { ApiGatewayRequestContextV2, LambdaContext, LambdaEvent } from "@hono/aws-lambda"
import { apiErrorHandler, withAuth, withResponse, withTracing } from "@repo/api/utils"
import {
  createDirectConversationSchema,
  getChatPageConversationSchema,
  getConversationMessagesSchema,
  getDirectConversationSchema,
  getMessageSchema,
  getPeerReadSchema,
  mediaUploadPresignUrlSchema,
} from "@repo/types/req"
import { validateWithZod } from "@repo/api/req"
import {
  chatPageConversationsController,
  createDirectConversationController,
  getDirectConversationController,
  getMediaUploadPresignedUrlController,
  getMessageController,
  getPeerReadController,
  listMessagesController,
} from "./conversatinos.controller"

type Bindings = {
  event: LambdaEvent
  requestContext: ApiGatewayRequestContextV2
  context: LambdaContext
}

const app = new Hono<{ Bindings: Bindings }>({ strict: false }).basePath("/api/conversations")

app.use(withResponse)
app.use(withTracing)
app.use(withAuth)

app.get("/chat", validateWithZod(getChatPageConversationSchema), chatPageConversationsController)
app.get("/messages", validateWithZod(getConversationMessagesSchema), listMessagesController)
app.get("/message", validateWithZod(getMessageSchema), getMessageController)
app.get("/peer-read", validateWithZod(getPeerReadSchema), getPeerReadController)

app.get("/direct", validateWithZod(getDirectConversationSchema), getDirectConversationController)

app.post(
  "/direct",
  validateWithZod(createDirectConversationSchema),
  createDirectConversationController,
)

app.post(
  "/media",
  validateWithZod(mediaUploadPresignUrlSchema),
  getMediaUploadPresignedUrlController,
)

app.onError(apiErrorHandler)

export const handler = handle(app)
