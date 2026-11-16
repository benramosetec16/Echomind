# EchoMind Libras Lab — Pipeline de Treinamento em Python

Este módulo faz parte da **Fase 1: Construção do Dataset Real de Libras** do projeto EchoMind. Ele contém o pipeline em Python responsável por carregar o dataset JSON exportado pelo **EchoMind Libras Lab**, normalizar e reamostrar temporalmente as coordenadas cinemáticas, dividir os dados por participante sem vazamento de dados (*data leakage*), treinar uma rede neural recorrente bidirecional (`BiLSTM`) e exportar o modelo para `ONNX`.

---

## 1. Instalação das Dependências

Crie um ambiente virtual e instale os pacotes necessários:

```bash
cd ml/libras
python -m venv venv

# Windows:
venv\Scripts\activate

# Linux/macOS:
source venv/bin/activate

pip install -r requirements.txt
```

---

## 2. Estrutura do Pipeline

- `dataset_loader.py`:
  - Carrega o JSON versionado (`formatVersion: 1.0.0`) gerado pelo EchoMind Libras Lab.
  - Filtra apenas amostras validadas (`reviewStatus: approved`).
  - Executa reamostragem temporal uniforme para $T=30$ timesteps usando interpolação spline.
  - Normalização espacial: coordenadas 3D relativas ao pulso ($P_i - P_0$) e escalonadas pelo tamanho da palma.
  - Divisão estratificada por participante (`GroupShuffleSplit` / `StratifiedGroupKFold`), assegurando que voluntários no teste nunca sejam vistos no treino.
- `train_model.py`:
  - Modelo `LibrasTemporalBiLSTM` (camadas recorrentes bidirecionais com temporal pooling e camadas densas de classificação).
  - Executa loop de treino real com cálculo de perda (`CrossEntropyLoss`), validação contínua e avaliação em conjunto de teste cego.
  - Gera matriz de confusão e relatório detalhado com Precision, Recall e F1-score por classe.
- `export_model.py`:
  - Converte o checkpoint PyTorch treinado (`.pt`) para o formato padronizado `ONNX` (`.onnx`) para execução em tempo real na web ou mobile.

---

## 3. Como Executar o Treinamento

Após exportar o dataset no painel do **Libras Lab** (`/dashboard/admin/libras-lab`), salve o arquivo `echomind-libras-dataset-full-YYYY-MM-DD.json` e execute:

```bash
python train_model.py \
  --dataset_path "../../data/libras_lab/echomind-libras-dataset.json" \
  --epochs 60 \
  --batch_size 16 \
  --lr 0.001 \
  --save_dir "./checkpoints"
```

---

## 4. Exportação do Modelo para ONNX

Para exportar os pesos para ONNX:

```bash
python export_model.py \
  --checkpoint "./checkpoints/best_libras_model.pt" \
  --output "./checkpoints/libras_model.onnx"
```

---

## 5. Critérios Éticos e LGPD

- **Pseudonimização:** Todos os dados de participantes são identificados exclusivamente por códigos alfanuméricos (`VOL-XXXX`).
- **Não-PII:** Nenhuma imagem ou vídeo facial bruto é retido.
- **Validação Linguística:** As classes de sinais são validadas de acordo com a gramática da Libras (Configuração de Mão, Ponto de Articulação, Movimento, Orientação e Expressões Não-Manuais).
