"""
EchoMind Libras Lab — Model Training & Evaluation Pipeline
FASE 1: Preparação da Estrutura de Treinamento

Arquitetura: Rede Neural Recorrente Bidirecional (BiLSTM + Dropout + Linear)
especificamente projetada para reconhecimento de sequências temporais de landmarks.

NOTA: Este script implementa a arquitetura real de aprendizado de máquina.
Não simula acurácias fictícias nem declara o modelo concluído sem treinamento em dataset validado.
"""

import argparse
import os
import json
import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import TensorDataset, DataLoader
from sklearn.metrics import classification_report, confusion_matrix
from dataset_loader import LibrasDatasetLoader


class LibrasTemporalBiLSTM(nn.Module):
    def __init__(
        self,
        input_dim: int = 126,
        hidden_dim: int = 128,
        num_layers: int = 2,
        num_classes: int = 10,
        dropout: float = 0.3,
    ):
        super().__init__()
        self.lstm = nn.LSTM(
            input_size=input_dim,
            hidden_size=hidden_dim,
            num_layers=num_layers,
            batch_first=True,
            bidirectional=True,
            dropout=dropout if num_layers > 1 else 0.0,
        )
        self.fc_block = nn.Sequential(
            nn.Dropout(dropout),
            nn.Linear(hidden_dim * 2, hidden_dim),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(hidden_dim, num_classes),
        )

    def forward(self, x):
        # x shape: (batch_size, timesteps, features)
        lstm_out, _ = self.lstm(x)
        # Usa média ponderada temporal dos estados ocultos (temporal pooling)
        pooled = torch.mean(lstm_out, dim=1)
        logits = self.fc_block(pooled)
        return logits


def train_epoch(model, loader, criterion, optimizer, device):
    model.train()
    total_loss = 0.0
    correct = 0
    total = 0

    for X_batch, y_batch in loader:
        X_batch, y_batch = X_batch.to(device), y_batch.to(device)

        optimizer.zero_grad()
        logits = model(X_batch)
        loss = criterion(logits, y_batch)
        loss.backward()
        optimizer.step()

        total_loss += loss.item() * X_batch.size(0)
        preds = torch.argmax(logits, dim=1)
        correct += (preds == y_batch).sum().item()
        total += y_batch.size(0)

    return total_loss / max(1, total), correct / max(1, total)


def evaluate(model, loader, criterion, device):
    model.eval()
    total_loss = 0.0
    all_preds = []
    all_targets = []

    with torch.no_grad():
        for X_batch, y_batch in loader:
            X_batch, y_batch = X_batch.to(device), y_batch.to(device)
            logits = model(X_batch)
            loss = criterion(logits, y_batch)

            total_loss += loss.item() * X_batch.size(0)
            preds = torch.argmax(logits, dim=1)
            all_preds.extend(preds.cpu().numpy())
            all_targets.extend(y_batch.cpu().numpy())

    total = len(all_targets)
    loss_avg = total_loss / max(1, total)
    acc = (
        np.mean(np.array(all_preds) == np.array(all_targets))
        if total > 0
        else 0.0
    )

    return loss_avg, acc, np.array(all_preds), np.array(all_targets)


def main():
    parser = argparse.ArgumentParser(description="Treinamento do Classificador de Libras")
    parser.add_argument(
        "--dataset_path",
        type=str,
        required=True,
        help="Caminho do arquivo JSON exportado pelo EchoMind Libras Lab",
    )
    parser.add_argument("--epochs", type=int, default=50, help="Número de épocas de treino")
    parser.add_argument("--batch_size", type=int, default=16, help="Tamanho do lote")
    parser.add_argument("--lr", type=float, default=1e-3, help="Taxa de aprendizado")
    parser.add_argument("--timesteps", type=int, default=30, help="Frames por amostra")
    parser.add_argument(
        "--save_dir",
        type=str,
        default="./checkpoints",
        help="Diretório para salvar pesos do modelo",
    )
    args = parser.parse_args()

    # 1. Carrega o Dataset
    loader = LibrasDatasetLoader(target_timesteps=args.timesteps)
    dataset = loader.load_json(args.dataset_path, only_approved=True)

    if len(dataset["samples"]) < 10:
        print(
            f"Erro: O dataset contém apenas {len(dataset['samples'])} amostras aprovadas. "
            "Colete pelo menos 10-20 amostras por classe no Libras Lab antes de executar o treinamento."
        )
        return

    # 2. Converte para Tensores NumPy
    X, y, participants, class_names = loader.prepare_numpy_arrays(dataset["samples"])

    # 3. Divisão de Treino/Val/Teste
    splits = loader.split_by_participant(X, y, participants)

    X_train, y_train = splits["train"]
    X_val, y_val = splits["val"]
    X_test, y_test = splits["test"]

    # Converte para PyTorch Tensors
    train_loader = DataLoader(
        TensorDataset(torch.from_numpy(X_train), torch.from_numpy(y_train)),
        batch_size=args.batch_size,
        shuffle=True,
    )
    val_loader = DataLoader(
        TensorDataset(torch.from_numpy(X_val), torch.from_numpy(y_val)),
        batch_size=args.batch_size,
        shuffle=False,
    )
    test_loader = DataLoader(
        TensorDataset(torch.from_numpy(X_test), torch.from_numpy(y_test)),
        batch_size=args.batch_size,
        shuffle=False,
    )

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Dispositivo de processamento: {device}")

    # 4. Inicializa o Modelo
    model = LibrasTemporalBiLSTM(
        input_dim=X.shape[2],
        hidden_dim=128,
        num_layers=2,
        num_classes=len(class_names),
        dropout=0.3,
    ).to(device)

    criterion = nn.CrossEntropyLoss()
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)

    os.makedirs(args.save_dir, exist_ok=True)
    best_val_loss = float("inf")
    best_checkpoint_path = os.path.join(args.save_dir, "best_libras_model.pt")

    print("\nIniciando Treinamento Real...")
    for epoch in range(1, args.epochs + 1):
        train_loss, train_acc = train_epoch(model, train_loader, criterion, optimizer, device)
        val_loss, val_acc, _, _ = evaluate(model, val_loader, criterion, device)

        if val_loss < best_val_loss:
            best_val_loss = val_loss
            torch.save(
                {
                    "epoch": epoch,
                    "model_state": model.state_dict(),
                    "class_names": class_names,
                    "class_to_idx": loader.class_to_idx,
                    "target_timesteps": args.timesteps,
                    "val_loss": val_loss,
                    "val_acc": val_acc,
                },
                best_checkpoint_path,
            )

        if epoch % 5 == 0 or epoch == args.epochs:
            print(
                f"Época [{epoch:02d}/{args.epochs:02d}] "
                f"Treino Loss: {train_loss:.4f} Acc: {train_acc*100:.1f}% | "
                f"Val Loss: {val_loss:.4f} Acc: {val_acc*100:.1f}%"
            )

    # 5. Avaliação Final no Conjunto de Teste
    if os.path.exists(best_checkpoint_path):
        checkpoint = torch.load(best_checkpoint_path, map_location=device)
        model.load_state_dict(checkpoint["model_state"])

    test_loss, test_acc, preds, targets = evaluate(model, test_loader, criterion, device)
    print("\n═══════════════════════════════════════════════════")
    print(f"RELATÓRIO DE AVALIAÇÃO FINAL (CONJUNTO DE TESTE)")
    print(f"Test Loss: {test_loss:.4f} | Acurácia Geral: {test_acc*100:.2f}%\n")

    report = classification_report(
        targets, preds, target_names=class_names, zero_division=0
    )
    print(report)

    cm = confusion_matrix(targets, preds)
    print("Matriz de Confusão:")
    print(cm)
    print("═══════════════════════════════════════════════════")


if __name__ == "__main__":
    main()
