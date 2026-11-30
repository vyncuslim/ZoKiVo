// Server-side research only; no existing login or callback route calls this module.
import type { NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { config, isRecovering } from '../mother-auth';
import { verifyApplicationAdmission } from '../../../research/vfsc/application-admission.mjs';
import { createMotherSessionReader, type MotherSessionSource } from '../../../research/vfsc/session-state.mjs';

export async function verifyZoKivoAdmission(request: NextRequest, mother: MotherSessionSource) {
  const { base, apikey } = config();
  const isSessionActive = createMotherSessionReader({ ...mother, issuer: base + '/auth/v1' });
  return verifyApplicationAdmission({
    request, site: 'https://zokivo.xyz', baseUrl: base, isSessionActive,
    loadAuth: async () => {
      const { auth } = createClient(base, apikey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      return {
        readAccessToken: async () => {
          const values = request.cookies.getAll('zk_auth_access');
          return !isRecovering(request) && values.length === 1 ? values[0].value : null;
        },
        getClaims: (token: string) => auth.getClaims(token),
        getUser: (token: string) => auth.getUser(token),
      };
    },
  });
}
