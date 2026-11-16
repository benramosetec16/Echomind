# Guia Operacional — EchoMind Libras Lab (Fase 1)

Este documento estabelece o protocolo técnico e ético para a coleta, rotulagem, validação e exportação de amostras cinemáticas de Língua Brasileira de Sinais (Libras) no **EchoMind Libras Lab**.

---

## 1. Visão Geral e Princípios Fundamentais

O **EchoMind Libras Lab** foi desenvolvido para solucionar a ausência de datasets cinemáticos abertos, padronizados e validados por pessoas surdas no ecossistema de visão computacional em navegadores web.

### Regras Mandatórias da Fase 1:
1. **Nenhum Reconhecimento Fictício:** Não são permitidas inferências simuladas ou heurísticas baseadas em regras de ângulos estáticos no lugar de modelos treinados com dados empíricos.
2. **Privacidade Estrita (Não-PII):** Não coletamos vídeos brutos do rosto dos participantes. Somente sequências temporais de coordenadas tridimensionais ($x, y, z$) dos 21 landmarks das mãos são salvas.
3. **Pseudonimização:** Todo voluntário é cadastrado exclusivamente com identificador anônimo (`VOL-XXXX`), registrando consentimento explícito.
4. **Respeito à Fonologia da Libras:** Todo sinal possui 5 parâmetros linguísticos obrigatórios:
   - **CM (Configuração de Mão):** Formato das mãos (ex: B, 5, S, D, Y).
   - **PA (Ponto de Articulação):** Local do corpo ou espaço neutro onde o sinal é executado.
   - **M (Movimento):** Direção, forma (retilíneo, circular, oscilatório) e frequência.
   - **O (Orientação):** Direção para a qual a palma da mão aponta.
   - **ENM (Expressões Não-Manuais):** Movimentos de cabeça, olhos e expressões faciais que compõem o morfema.

---

## 2. Protocolo de Captura e Configuração da Câmera

Para assegurar qualidade uniforme em todas as amostras coletadas:

| Parâmetro | Recomendação |
| :--- | :--- |
| **Iluminação** | Luz frontal difusa e uniforme. Evitar contraluz (janelas atrás do participante). |
| **Contraste de Fundo** | Fundo neutro (parede lisa) que contraste com o tom de pele do voluntário. |
| **Enquadramento** | Tronco superior visível (da cintura até acima da cabeça), mantendo espaço lateral para sinais amplos. |
| **Taxa de Amostragem** | Câmera a 30 FPS contínuos com resolução mínima recomendada de 640x480. |
| **Duração do Sinal** | Entre 0.8s e 3.5s para sinais simples; até 5.0s para sinais compostos (ex: *Bom dia*). |
| **Bi-manualidade** | Para sinais como *Ajuda* ou *Por favor*, ambas as mãos devem permanecer dentro do quadro. |

---

## 3. Fluxo de Trabalho Operacional (Passo a Passo)

```
1. REGISTRO DO PARTICIPANTE  ──► 2. SELEÇÃO DA CLASSE  ──► 3. CAPTURA TEMPORAL
   (Pseudônimo + Consentimento)   (Notas Linguísticas)      (Câmera WebRTC a 30 FPS)
                                                                    │
                                                                    ▼
6. EXPORTAÇÃO JSON           ◄── 5. CATÁLOGO / DATASET  ◄── 4. REPLAY E QUALIDADE
   (NumPy / PyTorch Ready)        (Aprovar / Rejeitar)       (Checklist Automático)
```

### Etapa 1: Registro e Consentimento
- Acesse `/dashboard/admin/libras-lab`.
- No card do voluntário, clique em **"Assinar Termo"**.
- Informe ou gere o código (`VOL-XXXX`) e a lateralidade (Destro, Canhoto ou Ambidestro).
- Marque o consentimento obrigatório e confirme.

### Etapa 2: Seleção e Estudo da Classe
- Selecione o sinal no dropdown.
- Leia o card de guia de execução: observe a Configuração de Mão (CM), o Ponto de Articulação (PA) e o Movimento (M).

### Etapa 3: Gravação da Sequência Temporal
- Posicione as mãos até que o badge indique **"1 mão detectada"** ou **"2 mãos detectadas"**.
- Clique em **"Iniciar Captura Temporal"**.
- Realize o sinal de forma fluida e clara.
- Clique em **"Finalizar Captura"**.

### Etapa 4: Replay e Verificação de Qualidade
- O player de landmarks será aberto imediatamente.
- Você pode:
  - Dar **Play / Pause** na animação do esqueleto;
  - Arrastar o slider de tempo milissegundo a milissegundo;
  - Ativar o **Rastro 3D** para visualizar a trajetória da ponta dos dedos;
  - Alternar para o **Modo Normalizado** para inspecionar a invariância em relação ao pulso.
- O checklist de qualidade valida automaticamente:
  - Mínimo de 15 frames gravados;
  - Duração entre 400ms e 12s;
  - Mãos presentes em pelo menos 65% dos frames;
  - Ausência de gaps temporais maiores que 400ms;
  - Coordenadas numéricas íntegras;
  - Presença de 2 mãos quando exigido pela classe.

### Etapa 5: Aprovação ou Descarte
- Se o checklist for aprovado e a execução linguística estiver correta, clique em **"Aceitar e Aprovar"**.
- Se a gravação foi cortada ou houve falha de iluminação, clique em **"Descartar"** e repita.

---

## 4. Estrutura do Dataset Exportado

Ao clicar em **"Exportar JSON"**, o arquivo gerado segue a especificação `formatVersion: 1.0.0`:

- `metadata`: Estatísticas gerais, data de geração, licença e participantes únicos.
- `samples[].frames[]`:
  - `frameIndex`: Índice sequencial do frame ($0 \dots F-1$).
  - `relativeTimestampMs`: Tempo decorrido em milissegundos desde o início da gravação ($t=0$).
  - `hands[]`:
    - `rawLandmarks`: 21 pontos com coordenadas normalizadas na tela ($0..1$).
    - `normalizedLandmarks`: 21 pontos centrados no pulso ($P_i - P_0$) e divididos pela distância euclidiana da palma ($P_0 \to P_9$).
    - `palmScale`: Escala anatômica calculada para o frame.
    - `handedness`: `'Left'` ou `'Right'`.

---

## 5. Pipeline de Machine Learning em Python (`ml/libras/`)

1. **Instalação:**
   ```bash
   cd ml/libras
   pip install -r requirements.txt
   ```

2. **Divisão Estratificada sem Vazamento de Dados (*Data Leakage*):**
   O `dataset_loader.py` agrupa os dados por voluntário (`GroupShuffleSplit`). Os voluntários avaliados no teste nunca participam do treinamento, garantindo a generalização do modelo para novos usuários.

3. **Treinamento da Rede BiLSTM:**
   ```bash
   python train_model.py --dataset_path "../../data/libras_lab/echomind-libras-dataset.json" --epochs 60
   ```

4. **Conversão para ONNX:**
   ```bash
   python export_model.py --checkpoint "./checkpoints/best_libras_model.pt" --output "./checkpoints/libras_model.onnx"
   ```

---

## 6. Tratamento de Erros Comuns

| Sintoma | Causa Provável | Solução |
| :--- | :--- | :--- |
| **"Nenhuma mão detectada" constante** | Iluminação insuficiente ou mão muito próxima da borda. | Aumente a iluminação frontal e mantenha as mãos centralizadas no enquadramento. |
| **"Amostra muito curta"** | Movimento executado com pressa excessiva (< 15 frames). | Execute o sinal em velocidade de conversação natural (~1 a 2 segundos). |
| **"Interrupção excessiva / Gaps"** | Oclusão da mão ou movimento rápido que ultrapassa o tempo de exposição da câmera. | Mantenha as mãos voltadas para o campo de visão sem cobri-las com o corpo. |
| **"Sinal bi-manual requer duas mãos"** | Para sinais como *Ajuda*, a segunda mão foi abaixada antes do final. | Mantenha ambas as mãos articuladas até clicar em finalizar captura. |
