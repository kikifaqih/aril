# UsahaKalku

Aplikasi web kalkulator HPP dan harga jual untuk usaha makanan/minuman. Ini adalah implementasi orisinal yang terinspirasi dari kebutuhan umum pengelolaan HPP UMKM, bukan salinan kode atau aset produk lain.

## Fitur

- Dashboard ringkasan jumlah menu, rata-rata HPP real, harga jual, dan margin.
- Master bahan baku: nama, harga beli, jumlah pembelian, satuan, dan biaya per satuan.
- Menu dan resep: banyak bahan per menu, biaya kemasan, harga jual, serta catatan.
- Rincian HPP bahan, HPP dasar, overhead, HPP real, profit, dan margin.
- Rekomendasi harga impas, harga aman, dan harga optimal.
- Simulasi harga jual GoFood, GrabFood, dan ShopeeFood berdasarkan fee yang dapat diubah.
- Bundling beberapa menu dengan diskon, perhitungan profit, dan margin paket.
- Pengaturan overhead, target margin, pembulatan harga, dan fee platform.
- Ekspor ringkasan menu ke CSV yang dapat dibuka di Excel atau Google Sheets.
- Tampilan responsif untuk desktop, tablet, dan ponsel.
- Database SQLite tersimpan di folder `data/`.

## Persyaratan

- Node.js **22.5 atau lebih baru**. Versi ini diperlukan karena aplikasi memakai modul SQLite bawaan Node.js (`node:sqlite`).
- Tidak perlu memasang paket npm tambahan.

## Menjalankan aplikasi

1. Ekstrak folder proyek.
2. Buka terminal pada folder `usaha-kalku`.
3. Jalankan:

   ```bash
   npm start
   ```

   atau langsung:

   ```bash
   node server.js
   ```

4. Buka `http://localhost:3000` pada browser.

Saat pertama kali dijalankan, aplikasi membuat database SQLite dan mengisi beberapa contoh bahan serta menu. Contoh tersebut dapat diedit atau dihapus.

## Cara kerja perhitungan

- Biaya per satuan bahan = harga pembelian ÷ jumlah dalam kemasan.
- Biaya bahan per porsi = biaya per satuan × jumlah yang dipakai dalam resep.
- HPP dasar = total biaya bahan + biaya kemasan.
- Biaya operasional = HPP dasar × persentase overhead.
- HPP real = HPP dasar + biaya operasional.
- Profit offline = harga jual offline − HPP real.
- Margin offline = profit offline ÷ harga jual offline × 100%.
- Rekomendasi harga marketplace = HPP real ÷ (1 − fee platform − target margin), kemudian dibulatkan ke atas sesuai pengaturan.

Semua persentase fee marketplace adalah asumsi yang diisi pengguna. Periksa biaya aktual sesuai kontrak dan program masing-masing platform. Perhitungan merupakan alat bantu pencatatan dan simulasi, bukan jaminan keuntungan.

## Penyimpanan dan penggunaan

Data tersimpan pada file `data/usahakalku.sqlite` di komputer/server tempat aplikasi dijalankan. Jika aplikasi akan dipakai banyak orang melalui internet, tambahkan autentikasi, HTTPS, kebijakan backup, dan pembatasan akses sebelum dipublikasikan. Versi awal ini tidak memiliki sistem akun atau sinkronisasi cloud.

Untuk backup, hentikan server lalu salin file `data/usahakalku.sqlite` ke lokasi aman. Jangan membagikan file database jika berisi informasi usaha yang bersifat pribadi.
