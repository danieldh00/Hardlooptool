import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** Who can sign in to this app (`/api/accounts`). */
const accountSchema = z.object({ id: z.string(), name: z.string(), email: z.string() })
const accountsSchema = z.object({ accounts: z.array(accountSchema) })

export type Account = z.infer<typeof accountSchema>
export interface NewAccount {
  name: string
  email: string
  password: string
  /** Password of who creates the account. */
  current_password: string
}

export async function fetchAccounts(client: ApiClient = api): Promise<Account[]> {
  return (await client.request('/api/accounts', { schema: accountsSchema })).accounts
}

export function createAccount(account: NewAccount, client: ApiClient = api): Promise<Account> {
  return client.request('/api/accounts', { method: 'POST', body: account, schema: accountSchema })
}
