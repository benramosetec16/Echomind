"""
EchoMind Libras Lab — Model Exporter (ONNX / TorchScript)
FASE 1: Preparação para Exportação do Modelo Treinado

Converte os pesos de um checkpoint PyTorch (.pt) para o padrão aberto ONNX,
permitindo inferência otimizada com aceleração por hardware ou execução no navegador.
"""

import argparse
import os
import torch
from train_model import LibrasTemporalBiLSTM


def export_to_onnx(checkpoint_path: str, output_onnx_path: str):
    if not os.path.exists(checkpoint_path):
        raise FileNotFoundError(f"Checkpoint não encontrado: {checkpoint_path}")

    checkpoint = torch.load(checkpoint_path, map_location="cpu")
    class_names = checkpoint["class_names"]
    target_timesteps = checkpoint.get("target_timesteps", 30)

    model = LibrasTemporalBiLSTM(
        input_dim=126,
        hidden_dim=128,
        num_layers=2,
        num_classes=len(class_names),
        dropout=0.0,  # Sem dropout em inferência
    )
    model.load_state_dict(checkpoint["model_state"])
    model.eval()

    # Tensor dummy para traçado de grafo: (batch=1, timesteps=30, features=126)
    dummy_input = torch.randn(1, target_timesteps, 126, dtype=torch.float32)

    os.makedirs(os.path.dirname(os.path.abspath(output_onnx_path)), exist_ok=True)

    torch.onnx.export(
        model,
        dummy_input,
        output_onnx_path,
        export_params=True,
        opset_version=14,
        do_constant_folding=True,
        input_names=["landmarks_sequence"],
        output_names=["class_logits"],
        dynamic_axes={
            "landmarks_sequence": {0: "batch_size"},
            "class_logits": {0: "batch_size"},
        },
    )

    # Salva também o dicionário de classes associado
    labels_path = output_onnx_path.replace(".onnx", "_labels.json")
    with open(labels_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "classes": class_names,
                "class_to_idx": checkpoint["class_to_idx"],
                "target_timesteps": target_timesteps,
                "format": "echomind-libras-onnx-v1.0",
            },
            f,
            indent=2,
            ensure_ascii=False,
        )

    print(f"Modelo exportado com sucesso para ONNX: {output_onnx_path}")
    print(f"Metadados de classes salvos em: {labels_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Exporta modelo treinado para ONNX")
    parser.add_argument("--checkpoint", type=str, required=True, help="Caminho do .pt")
    parser.add_argument("--output", type=str, default="./checkpoints/libras_model.onnx")
    args = parser.parse_args()

    export_to_onnx(args.checkpoint, args.output)
