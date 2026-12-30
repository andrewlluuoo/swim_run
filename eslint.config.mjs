import { globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default [
  globalIgnores(['dist', 'source_package', 'server', '**/components/ui/**']),
  ...tseslint.configs.recommended,
]
