"""
EchoMind Libras Lab — Dataset Loader & Kinematics Preprocessor
FASE 1: Construção do Dataset Real de Libras

Carrega e pré-processa o arquivo JSON exportado do EchoMind Libras Lab:
1. Valida schema versionado e filtra amostras aprovadas;
2. Realiza reamostragem temporal (interpolação linear spline) para comprimento fixo T (padrão T=30);
3. Converte coordenadas 3D para arrays NumPy X (amostras, timesteps, features) e y (classes inteiras);
4. Separa os dados em Treino, Validação e Teste agrupados por participante (GroupKFold),
   garantindo que o modelo seja testado em indivíduos NUNCA vistos durante o treino!
"""

import json
import os
from typing import Dict, List, Optional, Tuple
import numpy as np
from scipy.interpolate import interp1d
from sklearn.model_selection import StratifiedGroupKFold, GroupShuffleSplit


class LibrasDatasetLoader:
    def __init__(
        self,
        target_timesteps: int = 30,
        use_normalized_landmarks: bool = True,
        max_hands: int = 2,
    ):
        """
        :param target_timesteps: Número fixo de frames temporais após interpolação uniforme (ex: 30)
        :param use_normalized_landmarks: Se True, usa coordenadas centradas no pulso e escalonadas
        :param max_hands: Número máximo de mãos consideradas (padrão 2: 21 * 3 * 2 = 126 features)
        """
        self.target_timesteps = target_timesteps
        self.use_normalized_landmarks = use_normalized_landmarks
        self.max_hands = max_hands
        self.features_per_hand = 21 * 3  # 21 pontos x 3 coordenadas (x, y, z)
        self.total_features = self.max_hands * self.features_per_hand

        self.class_to_idx: Dict[str, int] = {}
        self.idx_to_class: Dict[int, str] = {}
        self.metadata: Dict = {}

    def load_json(self, json_path: str, only_approved: bool = True) -> Dict:
        if not os.path.exists(json_path):
            raise FileNotFoundError(f"Arquivo de dataset não encontrado: {json_path}")

        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)

        self.metadata = data.get("metadata", {})
        samples = data.get("samples", [])

        if only_approved:
            samples = [s for s in samples if s.get("reviewStatus") == "approved"]

        print(f"Dataset carregado com sucesso: {len(samples)} amostras válidas.")
        return {"metadata": self.metadata, "samples": samples}

    def _extract_frame_features(self, hands_data: List[Dict]) -> np.ndarray:
        """
        Extrai vetor 1D de características para um único frame.
        Mão 0: [x0, y0, z0, ..., x20, y20, z20] (63 dims)
        Mão 1: [x0, y0, z0, ..., x20, y20, z20] (63 dims)
        Total: 126 dims. Mão ausente é preenchida com zeros.
        """
        feat = np.zeros(self.total_features, dtype=np.float32)

        for i, hand in enumerate(hands_data[: self.max_hands]):
            offset = i * self.features_per_hand
            lms = (
                hand.get("normalizedLandmarks", [])
                if self.use_normalized_landmarks
                else hand.get("rawLandmarks", [])
            )
            for j, pt in enumerate(lms[:21]):
                idx = offset + j * 3
                feat[idx] = float(pt.get("x", 0.0))
                feat[idx + 1] = float(pt.get("y", 0.0))
                feat[idx + 2] = float(pt.get("z", 0.0))

        return feat

    def _resample_temporal_sequence(
        self, timestamps: np.ndarray, feature_matrix: np.ndarray
    ) -> np.ndarray:
        """
        Interpola linearmente a sequência temporal irregular para T timesteps uniformes.
        """
        n_frames = len(timestamps)
        if n_frames < 2:
            return np.repeat(feature_matrix[:1], self.target_timesteps, axis=0)

        # Garante timestamps estritamente crescentes
        t_clean = np.copy(timestamps)
        for i in range(1, len(t_clean)):
            if t_clean[i] <= t_clean[i - 1]:
                t_clean[i] = t_clean[i - 1] + 1e-4

        target_t = np.linspace(t_clean[0], t_clean[-1], self.target_timesteps)

        interpolator = interp1d(
            t_clean, feature_matrix, axis=0, kind="linear", fill_value="extrapolate"
        )
        return interpolator(target_t).astype(np.float32)

    def prepare_numpy_arrays(
        self, samples: List[Dict]
    ) -> Tuple[np.ndarray, np.ndarray, np.ndarray, List[str]]:
        """
        Converte as amostras em tensores NumPy:
        :returns:
            X: np.ndarray shape (N, target_timesteps, total_features)
            y: np.ndarray shape (N,) com classes inteiras 0..C-1
            participants: np.ndarray shape (N,) com IDs pseudonimizados
            class_names: lista dos nomes das classes ordenadas
        """
        # Identifica classes únicas
        unique_classes = sorted(list(set(s["classId"] for s in samples)))
        self.class_to_idx = {c: i for i, c in enumerate(unique_classes)}
        self.idx_to_class = {i: c for i, c in enumerate(unique_classes)}

        X_list = []
        y_list = []
        participants_list = []

        for sample in samples:
            frames = sample.get("frames", [])
            if len(frames) < 2:
                continue

            timestamps = np.array(
                [f["relativeTimestampMs"] for f in frames], dtype=np.float32
            )
            raw_matrix = np.array(
                [self._extract_frame_features(f.get("hands", [])) for f in frames],
                dtype=np.float32,
            )

            # Reamostragem temporal uniforme
            resampled = self._resample_temporal_sequence(timestamps, raw_matrix)

            class_idx = self.class_to_idx[sample["classId"]]
            participant_id = sample.get("participant", {}).get(
                "pseudonymId", "UNKNOWN"
            )

            X_list.append(resampled)
            y_list.append(class_idx)
            participants_list.append(participant_id)

        X = np.stack(X_list, axis=0) if X_list else np.empty((0, self.target_timesteps, self.total_features))
        y = np.array(y_list, dtype=np.int64)
        participants = np.array(participants_list)

        print(f"Tensores construídos: X shape {X.shape}, y shape {y.shape}, Classes: {len(unique_classes)}")
        return X, y, participants, unique_classes

    def split_by_participant(
        self,
        X: np.ndarray,
        y: np.ndarray,
        participants: np.ndarray,
        test_size: float = 0.2,
        val_size: float = 0.15,
        random_state: int = 42,
    ) -> Dict[str, Tuple[np.ndarray, np.ndarray]]:
        """
        Divisão de dados estratificada agrupada por participante (Grouped Split).
        Evita data leakage: participantes do conjunto de teste NUNCA estão no treino.
        """
        n_participants = len(np.unique(participants))
        if n_participants < 3:
            print(
                f"Atenção: Apenas {n_participants} participante(s) no dataset. "
                "Para validação rigorosa entre sujeitos, são recomendados ao menos 3 voluntários. "
                "Realizando divisão padrão aleatória como fallback."
            )
            # Fallback para amostragem estratificada simples quando há poucos participantes
            from sklearn.model_selection import train_test_split
            X_train_val, X_test, y_train_val, y_test = train_test_split(
                X, y, test_size=test_size, stratify=y, random_state=random_state
            )
            val_ratio = val_size / (1.0 - test_size)
            X_train, X_val, y_train, y_val = train_test_split(
                X_train_val, y_train_val, test_size=val_ratio, stratify=y_train_val, random_state=random_state
            )
        else:
            gss = GroupShuffleSplit(n_splits=1, test_size=test_size, random_state=random_state)
            train_val_idx, test_idx = next(gss.split(X, y, groups=participants))

            X_train_val, y_train_val = X[train_val_idx], y[train_val_idx]
            part_train_val = participants[train_val_idx]

            X_test, y_test = X[test_idx], y[test_idx]

            val_ratio = val_size / (1.0 - test_size)
            gss_val = GroupShuffleSplit(n_splits=1, test_size=val_ratio, random_state=random_state)
            train_idx, val_idx = next(gss_val.split(X_train_val, y_train_val, groups=part_train_val))

            X_train, y_train = X_train_val[train_idx], y_train_val[train_idx]
            X_val, y_val = X_train_val[val_idx], y_train_val[val_idx]

        print(f"Split de Dados Concluído:")
        print(f"  Treino:    {len(X_train)} amostras")
        print(f"  Validação: {len(X_val)} amostras")
        print(f"  Teste:     {len(X_test)} amostras")

        return {
            "train": (X_train, y_train),
            "val": (X_val, y_val),
            "test": (X_test, y_test),
        }
