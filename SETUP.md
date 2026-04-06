# VAMFO - Setup do Projeto

## 1. Criar o projeto Expo com template (Web + iOS + Android)

```bash
npx create-expo-app@latest vamfo-app --template blank-typescript
cd vamfo-app
```

## 2. Instalar dependências do Supabase

```bash
npx expo install @supabase/supabase-js react-native-url-polyfill @react-native-async-storage/async-storage
```

## 3. Habilitar suporte Web

```bash
npx expo install react-dom react-native-web @expo/metro-runtime
```

## 4. Instalar Expo Router (navegação cross-platform)

```bash
npx expo install expo-router expo-linking expo-constants expo-status-bar
```

## 5. Testar nos 3 alvos

```bash
npx expo start --web      # Web
npx expo start --ios      # iOS (precisa de macOS + Xcode)
npx expo start --android  # Android (precisa de emulador ou device)
```

## 6. SQL no Supabase

1. Acesse o painel do Supabase > SQL Editor
2. Cole o conteúdo de `supabase/001_schema.sql`
3. Execute

---

Passo 2 (próxima sessão): configurar o cliente Supabase no app e criar as telas de Auth.
